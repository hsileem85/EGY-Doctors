import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  owned: [{ id: 11 }, { id: 12 }],
  writes: [] as Array<{ table: unknown; values: Record<string, unknown> }>,
  failWrite: false,
  transaction: vi.fn(),
}));
vi.mock("@workspace/db", async () => {
  const schema = await import("@workspace/db/schema");
  const tx = {
    select: () => {
      const query = {
        from: () => query, where: () => query, orderBy: () => query,
        for: async () => state.owned,
      };
      return query;
    },
    update: (table: unknown) => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          if (state.failWrite) throw new Error("database failure");
          state.writes.push({ table, values });
        },
      }),
    }),
  };
  state.transaction.mockImplementation((callback: (transaction: typeof tx) => unknown) => callback(tx));
  return { ...schema, db: { transaction: state.transaction } };
});
const { parseHospitalScheduleBatch, saveHospitalSchedules, HospitalScheduleScopeError } = await import("./hospital-schedules.js");

const doctor = (id = 11) => ({
  id, schedule: { Mon: { from: "09:00", to: "17:00" } },
  availabilityPeriod: "month", availabilityFrom: null, availabilityTo: null, sessionsPerHour: 2,
});
const parse = (data: unknown) => parseHospitalScheduleBatch({ doctors: [data] });

beforeEach(() => {
  state.owned = [{ id: 11 }, { id: 12 }];
  state.writes = [];
  state.failWrite = false;
  state.transaction.mockClear();
});

describe("hospital schedule batch validation", () => {
  it("normalizes legacy day keys and clears inactive custom dates", () => {
    const result = parse({ ...doctor(), schedule: { MON: { from: "09:00", to: "17:00" } },
      availabilityFrom: "2026-10-01", availabilityTo: "2026-10-20" });
    expect(result[0]).toMatchObject({ schedule: doctor().schedule, availabilityFrom: null, availabilityTo: null });
  });
  it("supports clearing all days without inventing slots", () => {
    expect(parse({ ...doctor(), schedule: {} })[0]?.schedule).toBeNull();
    expect(parse({ ...doctor(), schedule: null })[0]?.schedule).toBeNull();
  });
  it("preserves unset period and capacity", () => {
    expect(parse({ ...doctor(), availabilityPeriod: null, sessionsPerHour: null })[0])
      .toMatchObject({ availabilityPeriod: null, sessionsPerHour: null });
  });
  it.each([
    { schedule: { Mon: { from: "17:00", to: "09:00" } } },
    { schedule: { Mon: { from: "24:00", to: "25:00" } } },
    { schedule: { Mon: { from: "09:00", to: "09:00" } } },
    { schedule: { Other: { from: "09:00", to: "17:00" } } },
    { schedule: { Mon: { from: "09:00", to: "17:00" }, MON: { from: "10:00", to: "18:00" } } },
    { sessionsPerHour: 0 }, { sessionsPerHour: 13 }, { sessionsPerHour: 2.5 }, { id: 1.5 },
    { availabilityPeriod: "custom" },
    { availabilityPeriod: "custom", availabilityFrom: "2026-10-20", availabilityTo: "2026-10-01" },
    { availabilityPeriod: "custom", availabilityFrom: "2026-02-30", availabilityTo: "2026-03-10" },
  ])("rejects invalid schedule %j before writing", patch => {
    expect(() => parse({ ...doctor(), ...patch })).toThrow();
    expect(state.transaction).not.toHaveBeenCalled();
  });
  it("rejects empty and duplicate batches", () => {
    expect(() => parseHospitalScheduleBatch({ doctors: [] })).toThrow();
    expect(() => parseHospitalScheduleBatch({ doctors: [doctor(), doctor()] })).toThrow(/more than once/);
  });
  it("accepts a valid custom date range", () => {
    const row = { ...doctor(), availabilityPeriod: "custom", availabilityFrom: "2026-10-04", availabilityTo: "2026-10-30" };
    expect(parse(row)[0]).toEqual(row);
  });
});

describe("atomic hospital schedule persistence", () => {
  it("saves all doctor and clinic schedules in the same transaction without profile fields", async () => {
    const rows = parseHospitalScheduleBatch({ doctors: [doctor(11), doctor(12)] });
    expect(await saveHospitalSchedules(7, rows)).toEqual({ updatedIds: [11, 12] });
    expect(state.transaction).toHaveBeenCalledTimes(1);
    expect(state.writes).toHaveLength(4);
    state.writes.forEach(({ values }) => {
      expect(values).toMatchObject({
        schedule: JSON.stringify(doctor().schedule), availabilityPeriod: "month",
        availabilityFrom: null, availabilityTo: null, sessionsPerHour: 2,
      });
      expect(values).not.toHaveProperty("fee");
      expect(values).not.toHaveProperty("name");
      expect(values).not.toHaveProperty("affiliatedCenterId");
    });
  });
  it("rejects mixed owned/foreign or missing doctors before any write", async () => {
    state.owned = [{ id: 11 }];
    await expect(saveHospitalSchedules(7, parseHospitalScheduleBatch({ doctors: [doctor(11), doctor(12)] })))
      .rejects.toBeInstanceOf(HospitalScheduleScopeError);
    expect(state.writes).toHaveLength(0);
  });
  it("propagates a failed write through the transaction rather than reporting partial success", async () => {
    state.failWrite = true;
    await expect(saveHospitalSchedules(7, parse(doctor()))).rejects.toThrow();
  });
});