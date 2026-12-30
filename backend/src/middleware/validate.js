import { AppError } from '../http/appError.js';

function formatIssues(error) {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || 'root',
    message: issue.message,
  }));
}

export function validate(schemas) {
  return (req, _res, next) => {
    try {
      if (schemas.body) {
        const result = schemas.body.safeParse(req.body ?? {});
        if (!result.success) {
          throw new AppError(
            422,
            'VALIDATION_ERROR',
            'Request validation failed',
            formatIssues(result.error),
          );
        }
        req.validatedBody = result.data;
      }

      if (schemas.params) {
        const result = schemas.params.safeParse(req.params ?? {});
        if (!result.success) {
          throw new AppError(
            422,
            'VALIDATION_ERROR',
            'Invalid route parameters',
            formatIssues(result.error),
          );
        }
        req.validatedParams = result.data;
      }

      if (schemas.query) {
        const result = schemas.query.safeParse(req.query ?? {});
        if (!result.success) {
          throw new AppError(
            422,
            'VALIDATION_ERROR',
            'Invalid query parameters',
            formatIssues(result.error),
          );
        }
        req.validatedQuery = result.data;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}
