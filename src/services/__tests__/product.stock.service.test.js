jest.mock("../../config/db", () => ({
  product: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
}));

const prisma = require("../../config/db");
const productService = require("../product.service");
const { updateProductSchema } = require("../../validations/product.validation");

describe("product stock data flow", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test.each([0, 5])("accepts stock quantity %s in the update API schema", (stock) => {
    const { error, value } = updateProductSchema.validate({
      name: "Sample product",
      stock,
    });

    expect(error).toBeUndefined();
    expect(value.stock).toBe(stock);
  });

  test.each([0, 5])("saves stock quantity %s without changing other product fields", async (stock) => {
    const existing = {
      id: "product-id",
      name: "Sample product",
      slug: "sample-product",
      sku: "SAMPLE-1",
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
      stock: 10,
      images: [],
      tags: [],
      sizes: [],
      careInstructions: [],
      descriptionSections: null,
    };
    prisma.product.findUnique
      .mockResolvedValueOnce(existing)
      .mockResolvedValueOnce(null);
    prisma.product.findFirst.mockResolvedValue(null);
    prisma.product.update.mockResolvedValue({ ...existing, stock });

    const product = await productService.updateProduct("product-id", { stock });

    expect(prisma.product.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "product-id" },
        data: { stock },
      })
    );
    expect(product).toEqual(expect.objectContaining({
      stock,
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
    }));
  });

  test("returns zero inventory from the product detail API", async () => {
    prisma.product.findUnique.mockResolvedValue({
      id: "product-id",
      name: "Sample product",
      slug: "sample-product",
      sku: "SAMPLE-1",
      price: 7999,
      compareAtPrice: 15000,
      costPrice: 6500,
      stock: 0,
      images: [],
      tags: [],
      sizes: [],
      careInstructions: [],
      descriptionSections: null,
      category: null,
      reviews: [],
    });

    const product = await productService.getProductById("product-id");

    expect(product.stock).toBe(0);
  });
});
