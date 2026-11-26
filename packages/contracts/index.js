import trackingPlan from "./tracking-plan.json" with { type: "json" };

export { trackingPlan };

export function validProperties(name, properties) {
  if (!Object.hasOwn(trackingPlan.events, name) || !properties || typeof properties !== "object" || Array.isArray(properties)) {
    return false;
  }
  const rules = trackingPlan.events[name].properties;
  if (Object.keys(properties).length !== Object.keys(rules).length) return false;
  return Object.entries(rules).every(([key, rule]) => {
    if (!Object.hasOwn(properties, key)) return false;
    const value = properties[key];
    if (rule.enum) return rule.enum.includes(value);
    if (rule.type === "string") return typeof value === "string" && new RegExp(rule.pattern).test(value);
    return Number.isInteger(value) && value >= rule.minimum && value <= rule.maximum;
  });
}

export function validEnvelope(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) return false;
  const required = ["schema_version", "event_id", "project_id", "anonymous_id", "session_id", "event_name", "occurred_at", "properties", "consent_category"];
  return required.every((key) => Object.hasOwn(event, key)) &&
    Object.keys(event).every((key) => required.includes(key) || key === "user_id") &&
    event.schema_version === "1.0" && event.consent_category === "analytics" &&
    typeof event.event_id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(event.event_id) &&
    typeof event.project_id === "string" && /^[a-z0-9][a-z0-9-]{1,47}$/.test(event.project_id) &&
    typeof event.anonymous_id === "string" && /^anon-[a-z0-9-]{1,60}$/.test(event.anonymous_id) &&
    typeof event.session_id === "string" && /^session-[a-z0-9-]{1,56}$/.test(event.session_id) &&
    (!Object.hasOwn(event, "user_id") || (typeof event.user_id === "string" && /^person-[a-z0-9-]{1,57}$/.test(event.user_id))) &&
    typeof event.occurred_at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i.test(event.occurred_at) &&
    event.occurred_at.length <= 35 && Number.isFinite(Date.parse(event.occurred_at)) &&
    typeof event.event_name === "string" && validProperties(event.event_name, event.properties);
}
