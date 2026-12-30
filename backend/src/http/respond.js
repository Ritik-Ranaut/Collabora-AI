export function sendData(res, data, statusCode = 200) {
  res.status(statusCode).json({
    success: true,
    data,
  });
}

export function sendError(res, statusCode, code, message, requestId, details = null) {
  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message,
      requestId: requestId ?? null,
      details,
    },
  });
}
