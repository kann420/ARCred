import { NextResponse } from "next/server";
import { z } from "zod";

const basisPoints = 10_000n;
const feeBps = 250n;

const quoteRequestSchema = z.object({
  receivableAmount: z.string().regex(/^\d+$/),
  requestedAdvance: z.string().regex(/^\d+$/),
  completedJobs: z.number().int().nonnegative(),
  defaults: z.number().int().nonnegative(),
});

export async function POST(request: Request) {
  const parsed = quoteRequestSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: "INVALID_REQUEST" }, { status: 400 });
  }

  const { receivableAmount, requestedAdvance, completedJobs, defaults } = parsed.data;
  const receivable = BigInt(receivableAmount);
  const principal = BigInt(requestedAdvance);

  if (defaults > 0) {
    return NextResponse.json({
      ok: false,
      reason: "AGENT_HAS_DEFAULTS",
      maxLtvBps: 0,
      maxAdvance: "0",
    });
  }

  const maxLtvBps = completedJobs >= 3 ? 8000n : completedJobs > 0 ? 5000n : 2500n;
  const maxAdvance = (receivable * maxLtvBps) / basisPoints;
  const fee = (principal * feeBps) / basisPoints;
  const repayment = principal + fee;

  if (principal > maxAdvance) {
    return NextResponse.json({
      ok: false,
      reason: "REQUESTED_ADVANCE_EXCEEDS_POLICY",
      maxLtvBps: Number(maxLtvBps),
      maxAdvance: maxAdvance.toString(),
    });
  }

  if (repayment > receivable) {
    return NextResponse.json({
      ok: false,
      reason: "REPAYMENT_EXCEEDS_RECEIVABLE",
      maxLtvBps: Number(maxLtvBps),
      maxAdvance: maxAdvance.toString(),
    });
  }

  return NextResponse.json({
    ok: true,
    source: "next-api-demo-quote",
    maxLtvBps: Number(maxLtvBps),
    maxAdvance: maxAdvance.toString(),
    principal: principal.toString(),
    fee: fee.toString(),
    repayment: repayment.toString(),
    signerRequiredForOnchainBorrow: true,
  });
}
