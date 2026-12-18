jest.mock("../../config/db", () => ({
  product: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
}));

const prisma = require("../../config/db");
const productService = require("../product.service");

describe("product pricing data flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test("returns database selling, compare-at, and cost prices independently", async () => {
    prisma.product.findUnique.mockResolvedValue({
      id: "product-id",
      name: "Sample product",
      price: "7999",
      compareAtPrice: "15000",
      costPrice: "6500",
      images: [],
      sizes: [],
      careInstructions: [],
      descriptionSections: null,
      category: null,
    });

    const product = await productService.getProductById("product-id");

    expect(product).toEqual(
      expect.objectContaining({
        price: 7999,
        compareAtPrice: 15000,
        costPrice: 6500,
        salePrice: 7999,
      })
    );
  });

  test("updates each provided price without copying values between fields", async () => {
    const existing = {
      id: "product-id",
      name: "Sample product",
      slug: "sample-product",
      sku: "SAMPLE-1",
      price: 100,
      compareAtPrice: 200,
      costPrice: 50,
    };
    prisma.product.findUnique
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(null);
    prisma.product.findFirst.mockResolvedValue(null);
    prisma.product.update.mockResolvedValue({
      ...existing,
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
    });

    await productService.updateProduct("product-id", {
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
    });

    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "product-id" },
        data: {
          price: 7999,
          compareAtPrice: 15000,
          costPrice: 6500,
        },
        include: { category: true },
      })
    );
  });
});
