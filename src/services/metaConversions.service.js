const crypto = require("crypto");
const prisma = require("../config/db");
const env = require("../config/env");
const logger = require("../config/logger");

const MAX_ATTEMPTS = 8;
const MAX_BATCH_SIZE = 25;
const MAX_EVENT_AGE_SECONDS = 7 * 24 * 60 * 60;

function hash(value) {
  const normalized = String(value || "").trim().toLowerCase();
  return normalized ? crypto.createHash("sha256").update(normalized).digest("hex") : null;
}

function normalizePhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("00")) return digits.slice(2);
  if (digits.startsWith("0")) return `92${digits.slice(1)}`;
  return digits;
}

function normalizeSourceUrl(value, fallbackPath) {
  let frontend;
  try {
    frontend = new URL(env.FRONTEND_URL);
  } catch {
    return undefined;
  }
  try {
    const source = new URL(value);
    if (source.origin === frontend.origin) {
      return `${frontend.origin}${source.pathname}`;
    }
  } catch {}
  return `${frontend.origin}${fallbackPath}`;
}

function buildUserData({ email, phone, name, firstName, lastName, ip, userAgent, fbp, fbc }) {
  const names = String(name || "").trim().split(/\s+/);
  const normalizedFirstName = firstName || names[0] || "";
  const normalizedLastName = lastName || names.slice(1).join(" ");
  const userData = {};
  const emailHash = hash(email);
  const phoneHash = hash(normalizePhone(phone));
  const firstNameHash = hash(normalizedFirstName);
  const lastNameHash = hash(normalizedLastName);

  if (emailHash) userData.em = [emailHash];
  if (phoneHash) userData.ph = [phoneHash];
  if (firstNameHash) userData.fn = [firstNameHash];
  if (lastNameHash) userData.ln = [lastNameHash];
  if (ip) userData.client_ip_address = ip;
  if (userAgent) userData.client_user_agent = userAgent;
  if (fbp) userData.fbp = fbp;
  if (fbc) userData.fbc = fbc;
  return userData;
}

function buildPurchaseEvent(order, requestContext = {}) {
  const items = (order.items || []).map((item) => ({
    id: String(item.productId),
    quantity: Number(item.quantity),
    item_price: Number(item.price),
    name: item.product?.name || item.product?.title || "",
  }));
  const shipping = order.shippingAddress || {};
  const eventId = order.metaPurchaseEventId || crypto.randomUUID();
  const eventTime = order.metaPurchaseEventTime || Math.floor(Date.now() / 1000);
  return {
    eventId,
    eventName: "Purchase",
    eventTime,
    eventSourceUrl: normalizeSourceUrl(requestContext.sourceUrl, "/checkout"),
    payload: {
      user_data: buildUserData({
        email: shipping.email || order.customer?.email,
        phone: shipping.phone || order.customer?.phone,
        firstName: shipping.firstName,
        lastName: shipping.lastName,
        name: order.customer?.name,
        ip: requestContext.ip,
        userAgent: requestContext.userAgent,
        fbp: order.metaFbp || requestContext.fbp,
        fbc: order.metaFbc || requestContext.fbc,
      }),
      custom_data: {
        content_ids: items.map((item) => item.id),
        contents: items.map(({ id, quantity, item_price }) => ({ id, quantity, item_price })),
        content_type: "product",
        content_name: items.map((item) => item.name).filter(Boolean).join(", "),
        value: Number(order.total),
        discount: Number(order.discount || 0),
        shipping: Number(order.shippingCost || 0),
        currency: "PKR",
        num_items: items.reduce((sum, item) => sum + item.quantity, 0),
        order_id: order.orderNumber,
      },
    },
  };
}

function buildLeadEvent({ email, phone, name, requestContext = {}, sourcePath = "/", eventName = "Lead" }) {
  return {
    eventId: crypto.randomUUID(),
    eventName,
    eventTime: Math.floor(Date.now() / 1000),
    eventSourceUrl: normalizeSourceUrl(requestContext.sourceUrl, sourcePath),
    payload: {
      user_data: buildUserData({
        email,
        phone,
        name,
        ip: requestContext.ip,
        userAgent: requestContext.userAgent,
        fbp: requestContext.fbp,
        fbc: requestContext.fbc,
      }),
      custom_data: {},
    },
  };
}

async function queueEvent(database, event, orderId) {
  return database.metaConversionEvent.create({
    data: {
      eventId: event.eventId,
      eventName: event.eventName,
      eventTime: event.eventTime,
      eventSourceUrl: event.eventSourceUrl,
      payload: event.payload,
      ...(orderId ? { orderId } : {}),
    },
  });
}

async function enqueuePurchaseEvent(orderId) {
  if (!env.META_CAPI_ENABLED) return null;
  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: { include: { product: { include: { category: true } } } },
        customer: true,
      },
    });
    if (!order?.metaTrackingConsent || !order.metaPurchaseEventId) return null;

    const event = buildPurchaseEvent(order, {
      ip: order.metaClientIpAddress,
      userAgent: order.metaClientUserAgent,
      fbp: order.metaFbp,
      fbc: order.metaFbc,
    });
    const stored = await prisma.metaConversionEvent.upsert({
      where: {
        orderId_eventName: { orderId, eventName: "Purchase" },
      },
      create: {
        eventId: event.eventId,
        eventName: event.eventName,
        eventTime: event.eventTime,
        eventSourceUrl: event.eventSourceUrl,
        payload: event.payload,
        orderId,
      },
      update: {},
      select: { eventId: true },
    });
    if (stored.eventId !== order.metaPurchaseEventId) {
      logger.error("[meta-capi] purchase event ID mismatch", {
        orderId,
      });
      return null;
    }
    return stored.eventId;
  } catch (error) {
    logger.error("[meta-capi] Purchase event could not be queued", {
      failureCode: getSafeFailureCode(error),
    });
    return null;
  }
}

async function queuePurchaseEventSafely(orderId) {
  const eventId = await enqueuePurchaseEvent(orderId);
  if (eventId) processPendingEventsSafely({ orderId });
  return eventId;
}

function getSafeFailureCode(error) {
  if (error?.name === "AbortError") return "request_timeout";
  if (Number.isInteger(error?.status)) return `http_${error.status}`;
  if (typeof error?.code === "string" && /^[A-Z0-9_]+$/.test(error.code)) return error.code.toLowerCase();
  return "delivery_failed";
}

async function sendEvent(event) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const endpoint = new URL(`https://graph.facebook.com/${env.META_API_VERSION}/${env.META_PIXEL_ID}/events`);
    endpoint.searchParams.set("access_token", env.META_ACCESS_TOKEN);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        data: [{
          event_name: event.eventName,
          event_time: event.eventTime,
          event_id: event.eventId,
          action_source: "website",
          event_source_url: event.eventSourceUrl,
          ...event.payload,
        }],
      }),
      signal: controller.signal,
    });
    const result = await response.json();
    if (!response.ok || result?.error) {
      const error = new Error("Meta CAPI rejected the event");
      error.status = response.status;
      throw error;
    }
    if (result?.events_received !== 1) {
      const error = new Error("Meta CAPI did not confirm event receipt");
      error.code = "NO_EVENTS_RECEIVED";
      throw error;
    }
  } finally {
    clearTimeout(timeout);
  }
}

async function deliverEvent(id) {
  const now = new Date();
  const claimed = await prisma.metaConversionEvent.updateMany({
    where: { id, status: "PENDING", nextAttemptAt: { lte: now } },
    data: { status: "PROCESSING", attempts: { increment: 1 } },
  });
  if (!claimed.count) return false;

  const event = await prisma.metaConversionEvent.findUnique({ where: { id } });
  if (!event) return false;
  try {
    await sendEvent(event);
    await prisma.metaConversionEvent.update({
      where: { id },
      data: { status: "SENT", sentAt: new Date(), lastError: null, payload: {} },
    });
    return true;
  } catch (error) {
    const attempt = event.attempts;
    const failureCode = getSafeFailureCode(error);
    const delayMinutes = Math.min(60, 2 ** Math.max(0, attempt - 1));
    await prisma.metaConversionEvent.update({
      where: { id },
      data: {
        status: attempt >= MAX_ATTEMPTS ? "FAILED" : "PENDING",
        nextAttemptAt: new Date(Date.now() + delayMinutes * 60 * 1000),
        lastError: failureCode,
        ...(attempt >= MAX_ATTEMPTS ? { payload: {} } : {}),
      },
    });
    logger.warn("[meta-capi] event delivery failed", {
      eventId: event.eventId,
      eventName: event.eventName,
      attempt,
      failureCode,
    });
    return false;
  }
}

async function processPendingEvents({ orderId, eventId, limit = MAX_BATCH_SIZE } = {}) {
  if (!env.META_CAPI_ENABLED) return { attempted: 0, sent: 0 };

  const now = new Date();
  const oldestAllowedEventTime = Math.floor(Date.now() / 1000) - MAX_EVENT_AGE_SECONDS;
  await prisma.metaConversionEvent.updateMany({
    where: {
      status: { in: ["PENDING", "PROCESSING"] },
      eventTime: { lt: oldestAllowedEventTime },
    },
    data: { status: "FAILED", lastError: "event_expired", payload: {} },
  });

  if (!orderId && !eventId) {
    const missingPurchases = await prisma.order.findMany({
      where: {
        metaTrackingConsent: true,
        metaPurchaseEventId: { not: null },
        metaPurchaseEventTime: { gte: oldestAllowedEventTime },
        metaEvents: { none: { eventName: "Purchase" } },
        OR: [
          { paymentMethod: "COD" },
          { paymentMethod: { not: "COD" }, paymentStatus: "PAID" },
        ],
      },
      select: { id: true },
      take: MAX_BATCH_SIZE,
    });
    for (const order of missingPurchases) {
      await enqueuePurchaseEvent(order.id);
    }
  }

  await prisma.metaConversionEvent.updateMany({
    where: {
      status: "PROCESSING",
      updatedAt: { lt: new Date(Date.now() - 5 * 60 * 1000) },
    },
    data: { status: "PENDING", nextAttemptAt: now },
  });

  const where = {
    status: "PENDING",
    nextAttemptAt: { lte: now },
    ...(orderId ? { orderId } : {}),
    ...(eventId ? { eventId } : {}),
  };
  const events = await prisma.metaConversionEvent.findMany({
    where,
    select: { id: true },
    orderBy: { createdAt: "asc" },
    take: Math.min(MAX_BATCH_SIZE, Math.max(1, limit)),
  });

  let sent = 0;
  for (const event of events) {
    if (await deliverEvent(event.id)) sent += 1;
  }
  return { attempted: events.length, sent };
}

function processPendingEventsSafely(filters) {
  return processPendingEvents(filters).catch((error) => {
    logger.error("[meta-capi] outbox processing failed", {
      failureCode: getSafeFailureCode(error),
    });
  });
}

async function queueLeadEventSafely({ email, phone, name, requestContext, sourcePath, eventName = "Lead" }) {
  let event;
  if (!env.META_CAPI_ENABLED) {
    return buildLeadEvent({ email, phone, name, requestContext, sourcePath, eventName }).eventId;
  }
  try {
    event = buildLeadEvent({ email, phone, name, requestContext, sourcePath, eventName });
    await queueEvent(prisma, event);
  } catch (error) {
    logger.error("[meta-capi] Lead event could not be queued", {
      failureCode: getSafeFailureCode(error),
    });
    return event?.eventId || null;
  }
  processPendingEventsSafely({ eventId: event.eventId });
  return event.eventId;
}

module.exports = {
  buildLeadEvent,
  buildPurchaseEvent,
  buildUserData,
  hash,
  normalizePhone,
  processPendingEvents,
  processPendingEventsSafely,
  queuePurchaseEventSafely,
  queueLeadEventSafely,
  queueEvent,
};
