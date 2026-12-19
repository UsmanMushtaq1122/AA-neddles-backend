jest.mock("../../config/db", () => ({
  product: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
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

  test.each([7999, 6500])(
    "does not mark compare-at price %s as a discount when it is not higher than selling price",
    async (compareAtPrice) => {
      prisma.product.findUnique.mockResolvedValue({
        id: "product-id",
        name: "Sample product",
        price: "7999",
        compareAtPrice: String(compareAtPrice),
        costPrice: "6000",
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
          compareAtPrice,
          salePrice: null,
        })
      );
    }
  );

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
      price: "7999",
      compareAtPrice: "15000",
      costPrice: "6500",
    });

    const updatedProduct = await productService.updateProduct("product-id", {
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
    });

    expect(updatedProduct).toEqual(
      expect.objectContaining({
        price: 7999,
        compareAtPrice: 15000,
        costPrice: 6500,
      })
    );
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

  test("updates prices while persisting product status as the database text value", async () => {
    const existing = {
      id: "product-id",
      name: "Sample product",
      slug: "custom-existing-slug",
      sku: "SAMPLE-1",
      status: "active",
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
      status: "active",
    });

    const updatedProduct = await productService.updateProduct("product-id", {
      name: "Sample product",
      price: 7999,
      status: "ACTIVE",
    });

    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "product-id" },
        data: { name: "Sample product", price: 7999, status: "active" },
      })
    );
    expect(updatedProduct.slug).toBe("custom-existing-slug");
  });

  test("creates a product with the submitted compare-at price", async () => {
    prisma.product.findFirst.mockResolvedValue(null);
    prisma.product.findUnique.mockResolvedValue(null);
    prisma.product.create.mockResolvedValue({
      id: "new-product-id",
      name: "New product",
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
      sizes: [],
      careInstructions: [],
      descriptionSections: null,
    });

    await productService.createProduct({
      name: "New product",
      sku: "NEW-1",
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
      stock: 1,
      categoryId: "category-id",
    });

    expect(prisma.product.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          price: 7999,
          compareAtPrice: 15000,
          costPrice: 6500,
        }),
      })
    );
  });

  test("clears only compare-at price when null is submitted", async () => {
    const existing = {
      id: "product-id",
      name: "Sample product",
      slug: "sample-product",
      sku: "SAMPLE-1",
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
    };
    prisma.product.findUnique
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(null);
    prisma.product.findFirst.mockResolvedValue(null);
    prisma.product.update.mockResolvedValue({
      ...existing,
      compareAtPrice: null,
    });

    await productService.updateProduct("product-id", { compareAtPrice: null });

    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "product-id" },
        data: { compareAtPrice: null },
        include: { category: true },
      })
    );
  });
});
