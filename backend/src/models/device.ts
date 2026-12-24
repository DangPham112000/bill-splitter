import { Schema, model, type InferSchemaType } from 'mongoose';

const deviceSchema = new Schema({
  // Random id generated and stored by the client (e.g. crypto.randomUUID in localStorage).
  deviceId: { type: String, required: true },
  // Derived from the user agent, e.g. "iPhone · Safari".
  label: { type: String, required: true, maxlength: 100 },
  // Optional name the user gives this device, e.g. "Dang's phone".
  nickname: { type: String, trim: true, maxlength: 50 },
  // Set on the one server-side "device" an account's AI agents act from over MCP (DAN-125).
  // Its deviceId never leaves the server, so only that account's agents can use it.
  agentUserId: { type: String },
  // Set on the server-side "device" another ecosystem app acts from for an account, one per app
  // (e.g. Journei adding what was bought on a trip). Kept on the server like the agent one.
  appUserId: { type: String },
  appOrigin: { type: String },
  firstSeenAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },
});

deviceSchema.index({ deviceId: 1 }, { unique: true });
deviceSchema.index(
  { agentUserId: 1 },
  { unique: true, partialFilterExpression: { agentUserId: { $type: 'string' } } },
);

deviceSchema.index(
  { appUserId: 1, appOrigin: 1 },
  { unique: true, partialFilterExpression: { appUserId: { $type: 'string' } } },
);

export type Device = InferSchemaType<typeof deviceSchema>;
export const DeviceModel = model('Device', deviceSchema);
