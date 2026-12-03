import { describe, expect, it } from "vitest";
import { assertCan, can, PermissionError, type Actor } from "./permissions";

const admin: Actor = { id: "admin-1", role: "Admin", active: true };
const rep: Actor = { id: "rep-1", role: "User", active: true };
const otherRep: Actor = { id: "rep-2", role: "User", active: true };
const inactiveAdmin: Actor = { ...admin, active: false };
const inactiveRep: Actor = { ...rep, active: false };

const repsLead = { ownerId: rep.id };
const official = { type: "Official" as const, ownerId: admin.id };
const repsPersonal = { type: "Personal" as const, ownerId: rep.id };

// One test per row of the PRD permission table (docs/roles-permissions.md).
describe("PRD permission table", () => {
  it("Invite users, assign roles, deactivate and reactivate: Admin yes, User no", () => {
    expect(can(admin, "user.manage")).toBe(true);
    expect(can(rep, "user.manage")).toBe(false);
  });

  it("View all companies, people, activities and dashboards: both", () => {
    expect(can(admin, "record.view")).toBe(true);
    expect(can(rep, "record.view")).toBe(true);
  });

  it("Create, edit and log activity on leads they own: both", () => {
    expect(can(rep, "lead.create")).toBe(true);
    expect(can(rep, "lead.edit", repsLead)).toBe(true);
    expect(can(admin, "lead.edit", { ownerId: admin.id })).toBe(true);
  });

  it("View and add notes on leads owned by others: both", () => {
    expect(can(otherRep, "record.view")).toBe(true);
    expect(can(otherRep, "lead.addNote")).toBe(true);
  });

  it("Log outreach on leads owned by others: Admin yes, User no (claimed)", () => {
    expect(can(admin, "lead.edit", repsLead)).toBe(true);
    expect(can(otherRep, "lead.edit", repsLead)).toBe(false);
  });

  it("Reassign the owner of a lead or company: Admin yes, User no", () => {
    expect(can(admin, "lead.reassign")).toBe(true);
    expect(can(rep, "lead.reassign")).toBe(false);
  });

  it("No approvals (D-043): anyone creates Official items; its creator or an Admin changes it", () => {
    expect(can(rep, "library.create", { type: "Official" })).toBe(true);
    const repsOfficial = { type: "Official" as const, ownerId: rep.id };
    for (const action of ["library.edit", "library.delete"] as const) {
      expect(can(admin, action, official)).toBe(true);
      expect(can(rep, action, repsOfficial)).toBe(true);
      expect(can(otherRep, action, repsOfficial)).toBe(false);
    }
  });

  it("Create, edit and delete own Personal items: both", () => {
    for (const actor of [admin, rep]) {
      const own = { type: "Personal" as const, ownerId: actor.id };
      expect(can(actor, "library.create", { type: "Personal" })).toBe(true);
      expect(can(actor, "library.edit", own)).toBe(true);
      expect(can(actor, "library.delete", own)).toBe(true);
    }
  });

  it("…but not someone else's Personal items", () => {
    expect(can(otherRep, "library.edit", repsPersonal)).toBe(false);
    expect(can(otherRep, "library.delete", repsPersonal)).toBe(false);
  });

  it("View and duplicate anyone's Personal items: both", () => {
    expect(can(admin, "library.duplicate")).toBe(true);
    expect(can(otherRep, "library.duplicate")).toBe(true);
  });

  it("Proposing is retired (D-043)", () => {
    expect(can(rep, "library.propose", repsPersonal)).toBe(false);
    expect(can(rep, "plan.propose", repsPersonal)).toBe(false);
  });

  it("Plans (F17, D-043): anyone makes Official or Personal plans; creators (and Admins for Official) edit", () => {
    expect(can(admin, "plan.create", official)).toBe(true);
    expect(can(rep, "plan.create", official)).toBe(true);
    expect(can(rep, "plan.create", repsPersonal)).toBe(true);
    expect(can(admin, "plan.edit", official)).toBe(true);
    expect(can(rep, "plan.edit", { type: "Official", ownerId: rep.id })).toBe(true);
    expect(can(otherRep, "plan.edit", { type: "Official", ownerId: rep.id })).toBe(false);
    expect(can(rep, "plan.edit", repsPersonal)).toBe(true);
    expect(can(otherRep, "plan.edit", repsPersonal)).toBe(false);
    expect(can(admin, "plan.edit", repsPersonal)).toBe(false);
  });

  it("Plans: everyone uses Official plans; Personal plans are their owner's (Admins see all)", () => {
    expect(can(rep, "plan.use", official)).toBe(true);
    expect(can(rep, "plan.use", repsPersonal)).toBe(true);
    expect(can(otherRep, "plan.use", repsPersonal)).toBe(false);
    expect(can(admin, "plan.use", repsPersonal)).toBe(true);
    expect(can(inactiveRep, "plan.use", official)).toBe(false);
  });

  it("AI Resources (F20): Admins change the AI knowledge and sales resources; Users read", () => {
    expect(can(admin, "knowledge.edit")).toBe(true);
    expect(can(rep, "knowledge.edit")).toBe(false);
    expect(can(admin, "resources.manage")).toBe(true);
    expect(can(rep, "resources.manage")).toBe(false);
    expect(can(rep, "record.view")).toBe(true);
  });

  it("only Admins see the Team tab on Today (R8)", () => {
    expect(can(admin, "today.team")).toBe(true);
    expect(can(rep, "today.team")).toBe(false);
  });

  it("only Admins report on the team and manage scheduled reports (R9)", () => {
    expect(can(admin, "reports.team")).toBe(true);
    expect(can(rep, "reports.team")).toBe(false);
    expect(can(admin, "reports.schedule")).toBe(true);
    expect(can(rep, "reports.schedule")).toBe(false);
  });

  it("only Admins delete people and delete or merge companies (D-040)", () => {
    expect(can(admin, "lead.delete")).toBe(true);
    expect(can(rep, "lead.delete")).toBe(false);
  });

  it("Approve or reject proposals: Admin yes, User no", () => {
    expect(can(admin, "proposal.decide")).toBe(true);
    expect(can(rep, "proposal.decide")).toBe(false);
  });

  it("Read Product Facts and Playbook Settings: both", () => {
    expect(can(admin, "settings.read")).toBe(true);
    expect(can(rep, "settings.read")).toBe(true);
  });

  it("Edit Product Facts and Playbook Settings: Admin yes, User no", () => {
    expect(can(admin, "settings.edit")).toBe(true);
    expect(can(rep, "settings.edit")).toBe(false);
  });

  it("View the Audit Log: Admin yes, User no", () => {
    expect(can(admin, "audit.view")).toBe(true);
    expect(can(rep, "audit.view")).toBe(false);
  });

  it("Edit or delete Audit Log entries: no one", () => {
    expect(can(admin, "audit.modify")).toBe(false);
    expect(can(rep, "audit.modify")).toBe(false);
  });
});

describe("calendar (F22)", () => {
  it("manage your own calendar; Admins manage anyone's", () => {
    expect(can(rep, "calendar.manage", { ownerId: rep.id })).toBe(true);
    expect(can(rep, "calendar.manage", { ownerId: admin.id })).toBe(false);
    expect(can(admin, "calendar.manage", { ownerId: rep.id })).toBe(true);
    expect(can(inactiveRep, "calendar.manage", { ownerId: inactiveRep.id })).toBe(false);
  });
});

describe("deactivated users", () => {
  it("can do nothing, not even read", () => {
    for (const actor of [inactiveAdmin, inactiveRep]) {
      expect(can(actor, "record.view")).toBe(false);
      expect(can(actor, "settings.read")).toBe(false);
      expect(can(actor, "user.manage")).toBe(false);
      expect(can(actor, "lead.edit", { ownerId: actor.id })).toBe(false);
      expect(can(actor, "library.create", { type: "Personal" })).toBe(false);
    }
  });
});

describe("assertCan", () => {
  it("passes silently when allowed", () => {
    expect(() => assertCan(admin, "user.manage")).not.toThrow();
  });

  it("throws 'Not allowed' when refused", () => {
    expect(() => assertCan(rep, "user.manage")).toThrow(PermissionError);
    expect(() => assertCan(rep, "user.manage")).toThrow("Not allowed");
  });

  it("tells a deactivated user to contact their admin", () => {
    expect(() => assertCan(inactiveRep, "record.view")).toThrow(
      "Access disabled, contact your admin",
    );
  });
});

describe("MCP connector (F31)", () => {
  it("any active user connects Claude; only Admins import", () => {
    expect(can(rep, "mcp.connect")).toBe(true);
    expect(can(admin, "mcp.connect")).toBe(true);
    expect(can(inactiveRep, "mcp.connect")).toBe(false);
    expect(can(admin, "mcp.import")).toBe(true);
    expect(can(rep, "mcp.import")).toBe(false);
    expect(can(inactiveAdmin, "mcp.import")).toBe(false);
  });
});
