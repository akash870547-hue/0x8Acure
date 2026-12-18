import { z } from "zod";
const field = z
  .string()
  .trim()
  .min(1)
  .max(600)
  .regex(/^[^\x00-\x1f]+$/);
const paragraph = z
  .string()
  .trim()
  .min(1)
  .max(2000)
  .transform((text) => text.replace(/\s+/g, " "));
const address = z.string().trim().email().max(254);
const site = field
  .refine((value) => {
    try {
      const url = new URL(value.includes("://") ? value : "https://" + value);
      return (
        ["http:", "https:"].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        url.hostname.includes(".") &&
        url.pathname === "/" &&
        !url.search &&
        !url.hash
      );
    } catch {
      return false;
    }
  }, "Enter a website domain without a path.")
  .transform((value) =>
    new URL(value.includes("://") ? value : "https://" + value).hostname.toLowerCase().replace(/\.$/, ""),
  );
export const forgeInput = z
  .object({
    version: z.literal(1),
    organization: field.max(120),
    domain: site,
    contactEmail: address,
    grievanceName: field,
    grievanceEmail: address,
    grievanceAddress: paragraph,
    data: z.array(field).min(1).max(10),
    grounds: z
      .array(field)
      .min(1)
      .max(5)
      .refine((items) => items.includes("Consent")),
    processors: z.array(field).max(7),
    storage: z.enum(["India only", "Global locations"]),
    retentionMonths: z.number().int().min(1).max(600),
    deletionWorkflow: paragraph,
    grievanceSla: z.enum(["7", "15", "30"]),
    purpose: paragraph,
    service: paragraph,
    withdrawal: paragraph,
    rights: paragraph,
    identifier: paragraph,
    escalation: paragraph,
    consent: paragraph,
    confirmed: z.literal(true),
  })
  .strict();
export const documents = ["notice", "consent", "grievance", "rights"];
const label = "draft, needs legal review";
export function packSections(order, input, part) {
  const a = forgeInput.parse(input);
  const owner = a.organization + " · " + a.domain;
  const contact = "Privacy contact: " + a.contactEmail;
  const grievance =
    "Grievance contact: " + a.grievanceName + " · " + a.grievanceEmail + " · " + a.grievanceAddress;
  const data = "Personal data: " + a.data.join(", ") + ".";
  const purpose = "Purpose: " + a.purpose;
  const withdrawal = "Withdraw consent: " + a.withdrawal;
  const request = "Submit a rights request: " + a.rights;
  const board = "Complaint to the Data Protection Board after internal grievance review: " + a.escalation;
  const target =
    "Organisation’s stated response target: " + a.grievanceSla + " days. Confirm before publication.";
  const drafts = {
    notice: [
      "Privacy notice",
      owner,
      "Service or use: " + a.service,
      data,
      purpose,
      "Processing grounds selected: " + a.grounds.join(", "),
      "Processors listed: " + (a.processors.join(", ") || "None specified"),
      "Storage: " + a.storage + ". Stated retention: " + a.retentionMonths + " months.",
      contact,
      withdrawal,
      request,
      grievance,
      board,
    ],
    consent: [
      "Consent copy",
      owner,
      "Service or use: " + a.service,
      data,
      purpose,
      "Affirmative choice: " + a.consent,
      withdrawal,
      contact,
      "Review that the choice is optional and withdrawal is as easy as giving consent.",
    ],
    grievance: [
      "Grievance policy",
      owner,
      grievance,
      "Send a description of the issue and the related service to the grievance contact.",
      target,
      "For the reviewer: record receipt, assign the case, review the request and communicate the outcome.",
      board,
    ],
    rights: [
      "Rights-request workflow",
      owner,
      contact,
      "1. " + request,
      "2. Verify identity using the stated particulars: " + a.identifier,
      "3. Route the request for access, correction, completion, updating, erasure or nomination to its owner.",
      "4. For erasure: " + a.deletionWorkflow,
      "5. Record the decision and provide the outcome and grievance route.",
      grievance,
      board,
    ],
  };
  return Object.fromEntries(
    (part ? [part] : documents).map((key) => {
      const [title, ...lines] = drafts[key];
      return [title, [label, ...lines]];
    }),
  );
}
