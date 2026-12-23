export class ApiError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
    public readonly code: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export class BadRequestError extends ApiError {
  constructor(message: string, code = "BAD_REQUEST") {
    super(400, message, code);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message: string, code = "FORBIDDEN") {
    super(403, message, code);
  }
}

export class NotFoundError extends ApiError {
  constructor(message: string, code = "NOT_FOUND") {
    super(404, message, code);
  }
}

export class ConflictError extends ApiError {
  constructor(message: string, code = "CONFLICT") {
    super(409, message, code);
  }
}

export class TooManyRequestsError extends ApiError {
  constructor(message: string, code = "TOO_MANY_REQUESTS") {
    super(429, message, code);
  }
}
