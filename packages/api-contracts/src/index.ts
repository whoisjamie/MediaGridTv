import { Type } from "@sinclair/typebox";

export const ApiErrorSchema = Type.Object({
  error: Type.Object({
    code: Type.String(),
    message: Type.String(),
    details: Type.Optional(Type.Unknown()),
    requestId: Type.Optional(Type.String()),
  }),
});

export const HealthResponseSchema = Type.Object({
  data: Type.Object({
    status: Type.Literal("ok"),
    service: Type.String(),
    timestamp: Type.String({ format: "date-time" }),
  }),
});

export type ApiEnvelope<T> = {
  data: T;
};

export type ApiError = {
  error: {
    code: string;
    message: string;
    details?: unknown;
    requestId?: string;
  };
};
