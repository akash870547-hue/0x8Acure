// Static hosts must use the Render Express API so there is only one writer.
export default function razorpayHandler(req, res) {
  const origin = process.env.VITE_API_BASE_URL;
  const action = req.query.action;
  if (!origin?.startsWith("https://") || !["create-order", "verify-payment"].includes(action))
    return res.status(503).json({ error: "Configure the Express API origin." });
  return res.redirect(307, new URL("/api/" + action, origin).href);
}
