jest.mock("../../config/db", () => ({
  siteSetting: {
    upsert: jest.fn(),
    findMany: jest.fn(),
  },
  $transaction: jest.fn(),
}));

const prisma = require("../../config/db");
const settingsController = require("../settings.controller");

describe("settings controller", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prisma.siteSetting.upsert.mockImplementation(({ where, update, create }) =>
      Promise.resolve({
        key: where.key,
        value: update.value ?? create.value,
      })
    );
    prisma.$transaction.mockImplementation((operations) => Promise.all(operations));
  });

  test("persists and returns every submitted setting without dropping other fields", async () => {
    const body = {
      contactEmail: "support@example.com",
      contactPhone: "+92 307 1234567",
      address: "Factory outlet, Lahore",
      brandName: "AA Needles",
    };
    const res = { json: jest.fn() };
    const next = jest.fn();

    await settingsController.upsertAll({ body }, res, next);

    expect(prisma.siteSetting.upsert).toHaveBeenCalledTimes(4);
    for (const [key, value] of Object.entries(body)) {
      expect(prisma.siteSetting.upsert).toHaveBeenCalledWith({
        where: { key },
        update: { value },
        create: { key, value },
      });
    }
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: body,
    });
    expect(next).not.toHaveBeenCalled();
  });

  test("returns the latest stored contact fields from the public settings endpoint", async () => {
    const storedSettings = [
      { key: "contactEmail", value: "support@example.com" },
      { key: "contactPhone", value: "+92 307 1234567" },
      { key: "address", value: "Factory outlet, Lahore" },
    ];
    prisma.siteSetting.findMany.mockResolvedValue(storedSettings);
    const res = { json: jest.fn() };
    const next = jest.fn();

    await settingsController.getAll({}, res, next);

    expect(prisma.siteSetting.findMany).toHaveBeenCalledTimes(1);
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: {
        contactEmail: "support@example.com",
        contactPhone: "+92 307 1234567",
        address: "Factory outlet, Lahore",
      },
    });
    expect(next).not.toHaveBeenCalled();
  });
});
