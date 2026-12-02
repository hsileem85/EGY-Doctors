import { describe, expect, it, vi } from "vitest";
import {
  collectCashBookingCommissionInTx,
  releaseBookingEscrowInTx,
} from "./wallet.service.js";

function disputedAppointmentTransaction() {
  const query = {
    limit: vi.fn().mockResolvedValue([{ status: "disputed" }]),
  };
  const tx = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => query),
      })),
    })),
  };
  return tx;
}

describe("wallet settlement dispute guard", () => {
  it("blocks direct cash commission collection while a report is open", async () => {
    const tx = disputedAppointmentTransaction();

    await expect(collectCashBookingCommissionInTx(tx as never, {
      ownerType: "DOCTOR",
      ownerId: "doctor-user",
      patientUserId: "patient-user",
      amount: 100,
      bookingId: "42",
    })).rejects.toThrow(/visit report is open/i);

    expect(tx.select).toHaveBeenCalledOnce();
  });

  it("blocks escrow release while a report is open", async () => {
    const tx = disputedAppointmentTransaction();

    await expect(releaseBookingEscrowInTx(tx as never, {
      ownerType: "DOCTOR",
      ownerId: "doctor-user",
      amount: 100,
      bookingId: "42",
      commissionRate: 0.1,
    })).rejects.toThrow(/visit report is open/i);

    expect(tx.select).toHaveBeenCalledOnce();
  });
});
