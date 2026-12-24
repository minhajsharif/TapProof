import { useEffect, useState } from "react";
import { verifyResponse, VerifyInputError, type VerifyReport } from "./engine";
import { toInput, type Form } from "./form";

export type Verification =
  | { state: "empty" }
  | { state: "input-error"; error: VerifyInputError }
  | { state: "report"; report: VerifyReport; checkedAt: number };

export async function verifyForm(form: Form): Promise<Verification> {
  if (form.response.trim() === "") return { state: "empty" };
  const input = toInput(form);
  const now = input.now ?? Math.floor(Date.now() / 1000);
  try {
    return { state: "report", report: await verifyResponse({ ...input, now }), checkedAt: now };
  } catch (error) {
    if (error instanceof VerifyInputError) return { state: "input-error", error };
    throw error;
  }
}

/** Checks again on every change. An answer for an older version of the form is dropped. */
export function useVerification(form: Form): Verification {
  const [verification, setVerification] = useState<Verification>({ state: "empty" });
  useEffect(() => {
    let current = true;
    void verifyForm(form).then((next) => {
      if (current) setVerification(next);
    });
    return () => {
      current = false;
    };
  }, [form]);
  return verification;
}
