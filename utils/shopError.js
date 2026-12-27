// An error whose text is safe and useful to show to the shopper or the shop owner.
class ShopError extends Error {
  constructor(message, { status = 409, code = 'order_refused', data } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

// Our database functions raise P0001 with a readable text. Anything else is internal.
const fromDatabase = (error) =>
  error?.code === 'P0001'
    ? new ShopError(error.message, { status: error.hint === 'missing' ? 404 : 409, code: error.hint || 'order_refused' })
    : new Error(`Database error: ${error?.message || error}`);

const sendError = (res, error, fallback) => {
  if (error instanceof ShopError) {
    return res.status(error.status).json({
      success: false,
      error: error.message,
      message: error.message,
      code: error.code,
      ...(error.data ? { data: error.data } : {})
    });
  }
  console.error(`${fallback}:`, error?.message || error);
  res.locals.reason = error?.message;
  return res.status(500).json({ success: false, error: 'Something went wrong. Please try again.', message: fallback });
};

module.exports = { ShopError, fromDatabase, sendError };
