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

const environmentSchema = z.object({
  VITE_FIREBASE_MODE: z.literal("emulator"),
  VITE_FIREBASE_PROJECT_ID: z.literal("demo-redhawks-golf"),
  VITE_FIREBASE_DEVICE_PREVIEW_ORIGIN: privatePreviewOrigin.optional(),
});

export type DemoEnvironment = z.infer<typeof environmentSchema>;

export function parseDemoEnvironment(input: unknown) {
  return environmentSchema.safeParse(input);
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
