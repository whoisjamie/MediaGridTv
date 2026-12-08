import { Type } from "@sinclair/typebox";

export const UuidSchema = Type.String({ format: "uuid" });
export const UtcDateTimeSchema = Type.String({ format: "date-time" });

export const CursorPaginationQuerySchema = Type.Object({
  cursor: Type.Optional(Type.String({ minLength: 1 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
});
