import { Type } from "@sinclair/typebox";

const PlaybackSessionSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
  deviceId: Type.String({ format: "uuid" }),
  videoId: Type.String({ format: "uuid" }),
  broadcastEventId: Type.Union([Type.String({ format: "uuid" }), Type.Null()]),
  startedAt: Type.String({ format: "date-time" }),
  endedAt: Type.Union([Type.String({ format: "date-time" }), Type.Null()]),
  maximumPositionMs: Type.Number(),
  watchedPercentage: Type.Number(),
  countedAsView: Type.Boolean(),
  completed: Type.Boolean(),
  startupTimeMs: Type.Union([Type.Number(), Type.Null()]),
});

export const CreatePlaybackSessionBodySchema = Type.Object({
  videoId: Type.String({ format: "uuid" }),
  broadcastEventId: Type.Optional(Type.String({ format: "uuid" })),
  startedAt: Type.Optional(Type.String({ format: "date-time" })),
  startupTimeMs: Type.Optional(Type.Number({ minimum: 0 })),
  positionMs: Type.Optional(Type.Number({ minimum: 0 })),
});

export const PlaybackEventSchema = Type.Object({
  sessionId: Type.Optional(Type.String({ format: "uuid" })),
  videoId: Type.String({ format: "uuid" }),
  type: Type.String({ minLength: 1, maxLength: 80 }),
  positionMs: Type.Optional(Type.Number({ minimum: 0 })),
  details: Type.Optional(Type.Unknown()),
  occurredAt: Type.Optional(Type.String({ format: "date-time" })),
});

export const PlaybackEventsBodySchema = Type.Object({
  events: Type.Array(PlaybackEventSchema, { minItems: 1, maxItems: 100 }),
});

export const CompletePlaybackSessionParamsSchema = Type.Object({
  id: Type.String({ format: "uuid" }),
});

export const CompletePlaybackSessionBodySchema = Type.Object({
  endedAt: Type.Optional(Type.String({ format: "date-time" })),
  positionMs: Type.Optional(Type.Number({ minimum: 0 })),
  completed: Type.Optional(Type.Boolean()),
});

export const PlaybackSessionResponseSchema = Type.Object({
  data: Type.Object({
    session: PlaybackSessionSchema,
  }),
});

export const PlaybackEventsResponseSchema = Type.Object({
  data: Type.Object({
    accepted: Type.Number(),
  }),
});
