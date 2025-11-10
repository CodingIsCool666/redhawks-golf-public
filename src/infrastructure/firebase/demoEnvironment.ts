import { z } from "zod";

const environmentSchema = z.object({
  VITE_FIREBASE_MODE: z.literal("emulator"),
  VITE_FIREBASE_PROJECT_ID: z.literal("demo-redhawks-golf"),
});

export type DemoEnvironment = z.infer<typeof environmentSchema>;

export function parseDemoEnvironment(input: unknown) {
  return environmentSchema.safeParse(input);
}
