import { z } from "zod";

export const connectorHeartbeatSchema = z.object({
  version: z.string().min(1).max(50),
  capabilities: z.array(z.string().min(1).max(80)).max(100),
  localTimestamp: z.iso.datetime(),
  health: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).default({}),
});

export const connectorJobResultSchema = z.object({
  success: z.boolean(),
  error: z.string().max(2000).optional(),
  result: z.record(z.string(), z.unknown()).optional(),
});

export type ConnectorHeartbeat = z.infer<typeof connectorHeartbeatSchema>;
export type ConnectorJobResult = z.infer<typeof connectorJobResultSchema>;

export type ConnectorJobEnvelope = {
  id: string;
  type: string;
  payload: unknown;
  attempt: number;
  issuedAt: string;
};
