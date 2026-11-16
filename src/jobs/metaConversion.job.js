const logger = require("../config/logger");
const metaConversionsService = require("../services/metaConversions.service");

async function runMetaConversionJob({ scheduled = false } = {}) {
  try {
    const result = await metaConversionsService.processPendingEvents();
    if (result.attempted || !scheduled) {
      logger.info("[meta-capi] outbox cycle completed", result);
    }
    return result;
  } catch (error) {
    logger.error("[meta-capi] outbox job failed", {
      failureCode: error?.code || "database_or_job_error",
    });
    return { attempted: 0, sent: 0 };
  }
}

module.exports = { runMetaConversionJob };
