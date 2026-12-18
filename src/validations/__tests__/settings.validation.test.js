const { settingsBulkUpdateSchema } = require("../common.validation");

describe("site settings bulk update validation", () => {
  test("preserves valid contact details and other settings", () => {
    const settings = {
      contactEmail: " support@example.com ",
      contactPhone: " +92 307 1234567 ",
      address: " Factory outlet, Lahore ",
      brandName: "AA Needles",
      socialLinks: { instagram: "https://instagram.com/example" },
    };

    const { error, value } = settingsBulkUpdateSchema.validate(settings, {
      abortEarly: false,
      stripUnknown: true,
    });

    expect(error).toBeUndefined();
    expect(value).toEqual({
      ...settings,
      contactEmail: "support@example.com",
      contactPhone: "+92 307 1234567",
      address: "Factory outlet, Lahore",
    });
  });

  test.each([
    ["contactEmail", "not-an-email"],
    ["contactPhone", "   "],
    ["address", "   "],
  ])("rejects invalid %s values", (key, value) => {
    const { error } = settingsBulkUpdateSchema.validate({
      contactEmail: "support@example.com",
      contactPhone: "+92 307 1234567",
      address: "Factory outlet, Lahore",
      [key]: value,
    });

    expect(error).toBeDefined();
  });
});
