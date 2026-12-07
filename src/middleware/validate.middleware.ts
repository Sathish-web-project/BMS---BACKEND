import { Request, Response, NextFunction } from 'express';
import { ZodObject } from 'zod';
import { AppError } from './error.middleware';

export const validate = (schema: ZodObject<any, any>) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      await schema.parseAsync({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      next();
    } catch (error: any) {
      next(new AppError('Validation Error', 400, error.issues || error.errors));
    }
  };
};
