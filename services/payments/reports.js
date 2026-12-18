import { forgeInput, packSections, documents } from "../dpdpforge/pack.js";
import { z } from "zod";
import PDFDocument from "pdfkit";
import { Document, Paragraph, HeadingLevel, Packer } from "docx";
import { day, active } from "./ledger.js";
import { requireState } from "./razorpay.js";
import { createHmac } from "node:crypto";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";

const label = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[^\x00-\x1f]+$/);
const scope = label.transform((s) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " "));
const store = z
  .object({
    category: z.enum(["Commerce", "Finance", "Health", "Education", "Social", "Productivity", "Other"]),
    selected: z.array(z.enum(["camera", "location", "contacts", "admob", "firebase", "analytics"])).max(6),
    encrypted: z.boolean(),
    deletionPath: z.boolean(),
  })
  .strict();
const incident = z
  .object({
    tier: z.enum(["Startup / MSME", "Regular Data Fiduciary", "Significant Data Fiduciary"]),
    data: z.array(label).max(6),
    principalCount: z.number().int().nonnegative().safe(),
    vector: label,
    controls: z.array(label).max(5),
    contained: z.boolean(),
  })
  .strict();
export const purchase = z
  .discriminatedUnion("service_type", [
    z.object({ service_type: z.literal("dpdpforge"), scope, input: forgeInput }).strict(),
    z.object({ service_type: z.literal("storeshield"), scope, input: store }).strict(),
    z.object({ service_type: z.literal("instant_audit_report"), scope, input: incident }).strict(),
  ])
  .refine(
    (data) => data.service_type !== "dpdpforge" || scope.parse(data.input.organization) === data.scope,
    "Organisation must match the purchase.",
  );
const checklist = [
  "Map every permission and SDK field to its collection purpose, recipient, retention period, and deletion behavior.",
  "Inspect Android manifest / web tags, runtime network traffic, SDK defaults, and privacy settings in release builds.",
  "Reconcile disclosures with Play Console Data Safety answers; document evidence and obtain accountable owner sign-off.",
  "Publish a clear privacy notice, grievance contact, data-principal request workflow, and applicable consent controls.",
];
const formats = {
  md: "text/markdown; charset=utf-8",
  pdf: "application/pdf",
  html: "text/html",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};
function sections(order, input) {
  if (order.sku === "storeshield")
    return {
      "Application profile": [
        input.category,
        "Permissions and SDKs: " + (input.selected.join(", ") || "None selected"),
        "Transport encryption: " + (input.encrypted ? "Reported" : "Review needed"),
        "Deletion path: " + (input.deletionPath ? "Reported" : "Review needed"),
      ],
      "Extended release checklist": [
        ...input.selected.map((name) => "Verify purpose and disclosure for " + name + "."),
        ...checklist,
      ],
    };
  return {
    "Incident summary": [
      input.tier,
      "Reported people affected: " + input.principalCount.toLocaleString("en-IN"),
      input.vector,
      "Data categories: " + (input.data.join(", ") || "Unspecified"),
      "Containment: " + (input.contained ? "Reported" : "Unconfirmed"),
    ],
    "Control review": [
      "Reported controls: " + (input.controls.join(", ") || "None selected"),
      ...input.controls.map((c) => "Record evidence for " + c + "."),
    ],
    "Review actions": [
      input.contained
        ? "Confirm containment with the incident owner."
        : "Assign an owner to confirm containment.",
      "Reconcile the affected population with the incident records.",
      ...input.data.map((d) => "Document scope and follow-up for " + d + "."),
      "Record outstanding actions and obtain owner sign-off.",
    ],
  };
}
export async function render(order, artifact, format, part) {
  const title = order.product.name;
  const groups = {
    "Report details": [
      "Organisation or application: " +
        (order.sku === "dpdpforge" ? artifact.payload.organization : order.scope),
      "Purchased " + order.paidAt.toISOString().slice(0, 10),
      "Revision " + (order.entitlement.regenerations + 1),
      "Based on user-provided inputs. Draft for review.",
    ],
    ...(order.sku === "dpdpforge"
      ? packSections(order, artifact.payload, part)
      : sections(order, artifact.payload)),
  };
  const lines = [
    { heading: true, text: title },
    ...Object.entries(groups).flatMap(([text, rows]) => [
      { heading: true, text },
      ...rows.map((text) => ({ text })),
    ]),
  ];
  if (format === "md") {
    const escape = (text) => text.replace(/([\\`*_{}[\]()#+.!<>|~-])/g, "\\$1").replaceAll("&", "&amp;");
    return Buffer.from(
      lines.map(({ heading, text }) => (heading ? "## " : "") + escape(text)).join("\n\n") + "\n",
    );
  }
  if (format === "html") {
    const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return Buffer.from(
      '<!doctype html><meta charset="utf-8"><title>' +
        escape(title) +
        "</title><main>" +
        lines
          .map(({ heading, text }) =>
            heading ? "<h2>" + escape(text) + "</h2>" : "<p>" + escape(text) + "</p>",
          )
          .join("") +
        "</main>",
    );
  }
  if (format === "docx")
    return Packer.toBuffer(
      new Document({
        sections: [
          {
            children: lines.map(
              ({ heading, text }) =>
                new Paragraph({ text, heading: heading ? HeadingLevel.HEADING_2 : undefined }),
            ),
          },
        ],
      }),
    );
  const pdf = new PDFDocument({ size: "A4", margin: 52 });
  const chunks = [];
  const output = new Promise((resolve, reject) =>
    pdf
      .on("data", (chunk) => chunks.push(chunk))
      .on("end", () => resolve(Buffer.concat(chunks)))
      .on("error", reject),
  );
  for (const { heading, text } of lines)
    pdf
      .font(heading ? "Helvetica-Bold" : "Helvetica")
      .fontSize(heading ? 16 : 11)
      .fillColor(heading ? "#006354" : "#152434")
      .text(text, { lineGap: 4 })
      .moveDown(0.65);
  pdf.end();
  return output;
}
const delivery = () => (process.env.NODE_ENV === "production" ? { provider: "razorpay" } : {});
const tokenKey = createHmac("sha256", process.env.JWT_SECRET || randomBytes(32))
  .update("artifact-download")
  .digest();
const formatsSchema = z.enum(["pdf", "html", "docx", "md"]);
export function reportRoutes(router, db, handler) {
  router.get(
    "/billing/library",
    handler(async (req, res, user) => {
      const orders = await db().order.findMany({
        where: { userId: user.id, ...delivery(), status: "paid", entitlement: active() },
        select: {
          sku: true,
          scope: true,
          paidAt: true,
          product: { select: { name: true } },
          entitlement: {
            select: { expiresAt: true, regenerations: true, artifact: { select: { id: true } } },
          },
        },
        orderBy: { paidAt: "desc" },
      });
      res.json({ orders });
    }),
  );
  async function owned(client, user, id) {
    const artifact = await client.generatedArtifact.findFirst({
      where: {
        id: z.string().uuid().parse(id),
        entitlement: { ...active(), order: { userId: user.id, ...delivery(), status: "paid" } },
      },
      include: { entitlement: { include: { order: { include: { product: true } } } } },
    });
    requireState(artifact, 404, "Report unavailable or access expired.");
    return artifact;
  }
  router.post(
    "/billing/artifacts/:id/regenerate",
    handler(async (req, res, user) => {
      const data = purchase.parse(req.body);
      await db().$transaction(async (tx) => {
        const artifact = await owned(tx, user, req.params.id);
        const { order } = artifact.entitlement;
        requireState(
          order.scope === data.scope &&
            order.sku === data.service_type &&
            (order.sku !== "dpdpforge" || data.input.domain === artifact.payload.domain),
          403,
          "Use the original organisation and report type.",
        );
        const now = new Date();
        const allowed = await tx.userEntitlement.updateMany({
          where: {
            id: artifact.entitlementId,
            ...active(now),
            regenerations: { lt: 3 },
            order: { paidAt: { gt: new Date(+now - 30 * day) }, status: "paid" },
          },
          data: { regenerations: { increment: 1 } },
        });
        requireState(
          allowed.count === 1,
          409,
          "The correction window or three-revision allowance has ended.",
        );
        await tx.generatedArtifact.update({ where: { id: artifact.id }, data: { payload: data.input } });
      });
      res.json({ ok: true });
    }),
  );
  router.post(
    "/billing/artifacts/:id/token",
    handler(async (req, res, user) => {
      const { format, part } = z
        .object({ format: formatsSchema, part: z.enum(documents).optional() })
        .strict()
        .parse(req.body);
      const artifact = await owned(db(), user, req.params.id);
      const pack = artifact.entitlement.order.sku === "dpdpforge";
      requireState(pack ? format !== "docx" : !part && format !== "md", 400, "Choose an available format.");
      res.json({
        token: jwt.sign({ format, part, artifact: artifact.id }, tokenKey, {
          subject: user.id,
          audience: "artifact",
          expiresIn: "2m",
        }),
      });
    }),
  );
  router.post(
    "/billing/artifacts/:id/download",
    handler(async (req, res, user) => {
      const { token } = z
        .object({ token: z.string().max(2048) })
        .strict()
        .parse(req.body);
      let claims;
      try {
        claims = jwt.verify(token, tokenKey, {
          audience: "artifact",
          subject: user.id,
          algorithms: ["HS256"],
        });
      } catch {
        requireState(false, 403, "Download link invalid or expired.");
      }
      requireState(claims.artifact === req.params.id, 403, "Download mismatch.");
      const format = formatsSchema.parse(claims.format);
      const artifact = await owned(db(), user, claims.artifact);
      const { order } = artifact.entitlement;
      const body = await render(
        { ...order, entitlement: artifact.entitlement },
        artifact,
        format,
        claims.part,
      );
      res
        .attachment(order.sku + (claims.part ? "-" + claims.part : "") + "." + format)
        .type(formats[format])
        .send(body);
    }),
  );
}
