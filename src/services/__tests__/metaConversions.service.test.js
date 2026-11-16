const crypto = require("crypto");
const env = require("../../config/env");
const metaConversionsService = require("../metaConversions.service");

describe("Meta Conversions API payloads", () => {
  test("normalizes Pakistani phone numbers and hashes eligible matching fields", () => {
    const userData = metaConversionsService.buildUserData({
      email: "Customer@Example.com ",
      phone: "0300 123 4567",
      name: "Ayesha Khan",
    });

    expect(userData.em).toEqual([
      crypto.createHash("sha256").update("customer@example.com").digest("hex"),
    ]);
    expect(userData.ph).toEqual([
      crypto.createHash("sha256").update("923001234567").digest("hex"),
    ]);
    expect(userData.fn).toEqual([
      crypto.createHash("sha256").update("ayesha").digest("hex"),
    ]);
    expect(userData.ln).toEqual([
      crypto.createHash("sha256").update("khan").digest("hex"),
    ]);
    expect(JSON.stringify(userData)).not.toContain("Customer@Example.com");
  });

  test("builds a purchase payload from persisted order data and keeps its stable event ID", () => {
    const order = {
      id: "order-id",
      orderNumber: "ORD-123",
      total: 5498,
      metaPurchaseEventId: "stable-order-event-id",
      metaFbp: "fb.1.123.456",
      shippingAddress: {
        email: "customer@example.com",
        phone: "03001234567",
        firstName: "Ayesha",
        lastName: "Khan",
      },
      items: [
        { productId: "product-id", quantity: 2, price: 2500, product: { name: "Sample Suit" } },
      ],
    };

    const event = metaConversionsService.buildPurchaseEvent(order, {
      sourceUrl: "https://shop.example/checkout?email=private@example.com",
      ip: "192.0.2.1",
      userAgent: "test-browser",
    });

    expect(event.eventId).toBe("stable-order-event-id");
    expect(event.eventName).toBe("Purchase");
    expect(event.eventSourceUrl).toBe(`${new URL(env.FRONTEND_URL).origin}/checkout`);
    expect(event.payload.custom_data).toMatchObject({
      content_ids: ["product-id"],
      contents: [{ id: "product-id", quantity: 2, item_price: 2500 }],
      content_name: "Sample Suit",
      content_type: "product",
      value: 5498,
      currency: "PKR",
      num_items: 2,
      order_id: "ORD-123",
    });
    expect(event.payload.user_data).toMatchObject({
      client_ip_address: "192.0.2.1",
      client_user_agent: "test-browser",
      fbp: "fb.1.123.456",
    });
    expect(JSON.stringify(event.payload.user_data)).not.toContain("customer@example.com");
  });

  test("builds a Contact event while keeping the default newsletter conversion as Lead", () => {
    const contactEvent = metaConversionsService.buildLeadEvent({
      email: "customer@example.com",
      sourcePath: "/contact",
      eventName: "Contact",
    });
    const leadEvent = metaConversionsService.buildLeadEvent({
      email: "customer@example.com",
    });

    expect(contactEvent.eventName).toBe("Contact");
    expect(contactEvent.eventSourceUrl).toBe(`${new URL(env.FRONTEND_URL).origin}/contact`);
    expect(leadEvent.eventName).toBe("Lead");
  });
});
