import { z } from "zod";

const ipv4 = z.ipv4();
const privatePreviewOrigin = z.string().refine((value) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (!ipv4.safeParse(url.hostname).success) return false;
  const [firstOctet, secondOctet] = url.hostname.split(".");
  const first = Number(firstOctet);
  const second = Number(secondOctet);
  const privateAddress =
    first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
  return (
    url.protocol === "https:" &&
    url.origin === value &&
    Boolean(url.port) &&
    privateAddress
  );
}, "Use the exact private HTTPS preview address.");

const demoEnvironmentSchema = z.object({
  VITE_FIREBASE_MODE: z.literal("emulator"),
  VITE_FIREBASE_PROJECT_ID: z.literal("demo-redhawks-golf"),
  VITE_FIREBASE_DEVICE_PREVIEW_ORIGIN: privatePreviewOrigin.optional(),
});

const hostedOrigin = z.string().refine((value) => {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const isLoopback =
    url.protocol === "http:" &&
    url.hostname === "127.0.0.1" &&
    Boolean(url.port);
  return url.origin === value && (url.protocol === "https:" || isLoopback);
}, "Use the exact HTTPS app origin or an explicit loopback rehearsal port.");

const hostedEnvironmentSchema = z.object({
  VITE_FIREBASE_MODE: z.literal("hosted"),
  VITE_FIREBASE_PROJECT_ID: z
    .string()
    .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/)
    .refine((value) => !value.startsWith("demo-")),
  VITE_FIREBASE_API_KEY: z.string().regex(/^\S+$/),
  VITE_FIREBASE_APP_ID: z.string().regex(/^\S+$/),
  VITE_FIREBASE_AUTH_DOMAIN: z.hostname(),
  VITE_FIREBASE_APP_ORIGIN: hostedOrigin,
  VITE_FIREBASE_DEVICE_PREVIEW_ORIGIN: z.undefined().optional(),
});

export type DemoEnvironment = z.infer<typeof demoEnvironmentSchema>;
export type FirebaseEnvironment =
  DemoEnvironment | z.infer<typeof hostedEnvironmentSchema>;

export function parseDemoEnvironment(input: unknown) {
  return demoEnvironmentSchema.safeParse(input);
}

export function readFirebaseEnvironment(
  mode: string,
  input: unknown,
): FirebaseEnvironment | null {
  if (mode === "emulator") {
    const result = parseDemoEnvironment(input);
    return result.success ? result.data : null;
  }
  if (mode === "hosted") {
    const result = hostedEnvironmentSchema.safeParse(input);
    return result.success ? result.data : null;
  }
  return null;
}

export function getDevicePreviewEndpoint(
  config: DemoEnvironment,
  pageOrigin: string | undefined,
) {
  const origin = config.VITE_FIREBASE_DEVICE_PREVIEW_ORIGIN;
  if (!origin) return null;
  if (origin !== pageOrigin) {
    throw new Error("Open the device preview at its configured HTTPS address.");
  }
  return { origin, host: new URL(origin).host };
}

export function getFirebasePreviewEndpoint(
  config: FirebaseEnvironment,
  pageOrigin: string | undefined,
) {
  if (config.VITE_FIREBASE_MODE === "emulator") {
    return getDevicePreviewEndpoint(config, pageOrigin);
  }
  if (config.VITE_FIREBASE_APP_ORIGIN !== pageOrigin) {
    throw new Error("Open Redhawks Golf at its configured address.");
  }
  return null;
}
