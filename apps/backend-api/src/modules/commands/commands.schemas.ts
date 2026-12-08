import { Type } from "@sinclair/typebox";

const CommandStatusSchema = Type.Union([
  Type.Literal("PENDING"),
  Type.Literal("QUEUED"),
  Type.Literal("DISPATCHED"),
  Type.Literal("RECEIVED"),
  Type.Literal("EXECUTING"),
  Type.Literal("SUCCEEDED"),
  Type.Literal("FAILED"),
  Type.Literal("EXPIRED"),
  Type.Literal("CANCELLED"),
]);

const PublicCommandSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  commandType: Type.String(),
  payload: Type.Unknown(),
  idempotencyKey: Type.String(),
  priority: Type.Integer(),
  expiresAt: Type.String({ format: "date-time" }),
  status: CommandStatusSchema,
  createdAt: Type.String({ format: "date-time" }),
});

export const AdminCreateCommandParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

export const AdminCreateCommandBodySchema = Type.Object({
  commandType: Type.String({ minLength: 1, maxLength: 80 }),
  payload: Type.Unknown(),
  idempotencyKey: Type.String({ minLength: 8, maxLength: 160 }),
  priority: Type.Optional(Type.Integer({ minimum: 0, maximum: 100 })),
  expiresAt: Type.String({ format: "date-time" }),
});

export const CommandResultBodySchema = Type.Object({
  status: Type.Union([Type.Literal("SUCCEEDED"), Type.Literal("FAILED")]),
  result: Type.Optional(Type.Unknown()),
  error: Type.Optional(Type.Unknown()),
});

export const CommandResponseSchema = Type.Object({
  data: Type.Object({
    command: PublicCommandSchema,
  }),
});

export const PendingCommandsResponseSchema = Type.Object({
  data: Type.Object({
    commands: Type.Array(PublicCommandSchema),
  }),
});
