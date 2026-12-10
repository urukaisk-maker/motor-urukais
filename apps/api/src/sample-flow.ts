import type { FlowDefinition } from "@flux/engine";
export const sampleFlow: FlowDefinition = {
  id: "flow-order-intake", name: "Order intake", active: true,
  nodes: [
    { id: "webhook", type: "webhook", name: "Webhook received", config: { path: "/hooks/order-intake" } },
    { id: "transform", type: "transform", name: "Shape payload", config: { mapping: { orderId: "{{order.id}}", email: "{{customer.email}}", event: "order.received", total: "{{order.total}}" } } },
    { id: "http", type: "http", name: "Send to HTTP endpoint", config: { url: "https://api.example.com/orders", method: "POST", headers: { "content-type": "application/json" }, body: { orderId: "{{orderId}}", email: "{{email}}", event: "{{event}}", total: "{{total}}" } } }
  ], edges: [{ source: "webhook", target: "transform" }, { source: "transform", target: "http" }]
};
