const prisma = require("../config/db");
const crypto = require("crypto");
const pagination = require("../utils/pagination");
const AppError = require("../utils/AppError");
const metaConversionsService = require("./metaConversions.service");

exports.createPayment = async ({ orderId, amount, paymentMethod, customerId }) => {
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) throw new AppError("Order not found", 404);

  if (order.customerId !== customerId) {
    throw new AppError("You are not authorized to pay for this order", 403);
  }

  const existingPayment = await prisma.payment.findFirst({
    where: { orderId, status: "COMPLETED" },
  });
  if (existingPayment) {
    throw new AppError("This order has already been paid for", 409);
  }

  const transactionId = `TXN_${crypto.randomBytes(12).toString("hex").toUpperCase()}`;

  const payment = await prisma.payment.create({
    data: {
      orderId,
      amount,
      paymentMethod,
      transactionId,
      status: "PENDING",
    },
  });

  return payment;
};

exports.verifyPayment = async (paymentId, adminUser) => {
  if (!adminUser || (adminUser.role !== "ADMIN" && adminUser.role !== "SUPER_ADMIN")) {
    throw new AppError("Only admins can verify payments", 403);
  }

  const paymentSnapshot = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!paymentSnapshot) throw new AppError("Payment not found", 404);

  const gatewayResponse = {
    verifiedBy: adminUser.id,
    gateway: paymentSnapshot.paymentMethod,
    transactionId: paymentSnapshot.transactionId,
    status: "success",
    verifiedAt: new Date().toISOString(),
  };

  const verification = await prisma.$transaction(async (tx) => {
    const claimed = await tx.payment.updateMany({
      where: { id: paymentId, status: "PENDING" },
      data: { status: "COMPLETED", gatewayResponse },
    });

    if (!claimed.count) {
      const current = await tx.payment.findUnique({
        where: { id: paymentId },
        include: { order: { select: { metaPurchaseEventId: true } } },
      });
      if (!current) throw new AppError("Payment not found", 404);
      if (current.status !== "COMPLETED") {
        throw new AppError("Payment is not in a pending state", 400);
      }
      const { order, ...currentPayment } = current;
      return { payment: currentPayment, metaPurchaseEventId: order.metaPurchaseEventId };
    }

    const payment = await tx.payment.findUnique({ where: { id: paymentId } });
    const order = await tx.order.update({
      where: { id: payment.orderId },
      data: { status: "CONFIRMED", paymentStatus: "PAID" },
      include: {
        items: { include: { product: { include: { category: true } } } },
        customer: true,
      },
    });

    let metaPurchaseEventId = order.metaPurchaseEventId;
    if (order.paymentMethod !== "COD" && order.metaTrackingConsent && !metaPurchaseEventId) {
      metaPurchaseEventId = crypto.randomUUID();
      await tx.order.update({
        where: { id: order.id },
        data: {
          metaPurchaseEventId,
          metaPurchaseEventTime: Math.floor(Date.now() / 1000),
        },
      });
    }

    return { payment, metaPurchaseEventId };
  });

  if (verification.metaPurchaseEventId) {
    metaConversionsService.queuePurchaseEventSafely(verification.payment.orderId);
  }
  return {
    ...verification.payment,
    ...(verification.metaPurchaseEventId ? { metaPurchaseEventId: verification.metaPurchaseEventId } : {}),
  };
};

exports.getPaymentByOrder = async (orderId, user) => {
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { customerId: true } });
  if (!order) return null;
  if (user.role !== "ADMIN" && user.role !== "SUPER_ADMIN" && order.customerId !== user.customerId) {
    return null;
  }
  const payment = await prisma.payment.findFirst({
    where: { orderId },
    orderBy: { createdAt: "desc" },
  });
  return payment || null;
};

exports.getAllPayments = async (query) => {
  const { page = 1, limit = 10, status } = query;
  const skip = pagination.getSkip(page, limit);
  const take = Math.min(parseInt(limit), 100);

  const where = {};
  if (status) where.status = status;

  const [payments, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      include: { order: true },
      skip,
      take,
      orderBy: { createdAt: "desc" },
    }),
    prisma.payment.count({ where }),
  ]);

  return { payments, total, page: parseInt(page), totalPages: Math.ceil(total / take) };
};

const orderEmailService = require("./orderEmail.service");

exports.refundPayment = async (paymentId, { amount, reason }, user = {}) => {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new AppError("Payment not found", 404);

  if (payment.status !== "COMPLETED") {
    throw new AppError("Only completed payments can be refunded", 400);
  }

  const refundAmt = amount ? parseFloat(amount) : payment.amount;
  if (isNaN(refundAmt) || refundAmt <= 0 || refundAmt > payment.amount) {
    throw new AppError("Invalid refund amount", 400);
  }

  const isPartial = refundAmt < payment.amount;
  const newStatus = isPartial ? "PARTIALLY_REFUNDED" : "REFUNDED";

  const updatedPayment = await prisma.$transaction(async (tx) => {
    const p = await tx.payment.update({
      where: { id: paymentId },
      data: {
        status: newStatus,
        gatewayResponse: {
          refundReason: reason || "Admin refund",
          refundedAmount: refundAmt,
          refundedAt: new Date().toISOString(),
        },
      },
    });

    await tx.order.update({
      where: { id: payment.orderId },
      data: {
        paymentStatus: newStatus,
      },
    });

    return p;
  });

  // 📧 Send customer email notification for processed refund
  const order = await prisma.order.findUnique({
    where: { id: payment.orderId },
    include: { items: { include: { product: true } }, customer: true },
  });

  if (order) {
    const emailResult = await orderEmailService.sendOrderRefund(order, updatedPayment, {
      amount: refundAmt,
      reason,
      status: newStatus,
      transactionId: payment.transactionId,
    });

    await orderEmailService.recordStatusHistory({
      orderId: order.id,
      status: order.status,
      from: order.status,
      note: `Refund of PKR ${refundAmt} processed (${newStatus}). Reason: ${reason || "N/A"}`,
      notificationResult: emailResult,
      changedBy: user?.id || null,
      changedByRole: user?.role || "ADMIN",
    });
  }

  return updatedPayment;
};
