const orderService = require("../services/order.service");

exports.getAllOrders = async (req, res, next) => {
  try {
    const result = await orderService.getAllOrders(req.query);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.getMyOrders = async (req, res, next) => {
  try {
    const result = await orderService.getOrdersByCustomer(req.user.customerId, req.query);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.getOrderById = async (req, res, next) => {
  try {
    const result = await orderService.getOrderById(req.params.id, req.user);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.createOrder = async (req, res, next) => {
  try {
    const metaTracking = req.body.metaTracking || {};
    const result = await orderService.createOrder(req.body, req.user, {
      ip: req.ip,
      userAgent: req.get("user-agent")?.slice(0, 1000),
      sourceUrl: metaTracking.sourceUrl,
      fbp: metaTracking.marketingConsent === true ? metaTracking.fbp : undefined,
      fbc: metaTracking.marketingConsent === true ? metaTracking.fbc : undefined,
    });
    res.status(201).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.updateOrderStatus = async (req, res, next) => {
  try {
    const result = await orderService.updateOrderStatus(req.params.id, req.body.status, req.user, req.body);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.updateOrderNotes = async (req, res, next) => {
  try {
    const result = await orderService.updateOrderNotes(req.params.id, req.body.notes, req.user);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.updateOrderTracking = async (req, res, next) => {
  try {
    const result = await orderService.updateOrderTracking(req.params.id, req.body, req.user);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.trackOrder = async (req, res, next) => {
  try {
    const result = await orderService.trackOrder(req.params.orderNumber);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

exports.deleteOrder = async (req, res, next) => {
  try {
    const result = await orderService.deleteOrder(req.params.id);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};
