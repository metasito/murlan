// The container's health probe, for the image's HEALTHCHECK and Coolify's (a command with no
// quotes or parentheses; the slim image has no curl).
const res = await fetch(`http://127.0.0.1:${process.env.PORT || 5000}/health/live`);
process.exit(res.ok ? 0 : 1);
