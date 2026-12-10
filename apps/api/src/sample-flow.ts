import type { FlowDefinition } from "@flux/engine";
export const sampleFlow: FlowDefinition = {
  id: "flow-order-intake", name: "Entrada de pedidos", active: true,
  nodes: [
    { id: "webhook", type: "webhook", name: "Pedido recibido", config: { path: "/hooks/order-intake" } },
    { id: "transform", type: "transform", name: "Preparar datos", config: { mapping: { orderId: "{{order.id}}", email: "{{customer.email}}", event: "pedido.recibido", total: "{{order.total}}" } } },
    { id: "http", type: "http", name: "Enviar a un servicio HTTP", config: { url: "https://api.example.com/orders", method: "POST", headers: { "content-type": "application/json" }, body: { orderId: "{{orderId}}", email: "{{email}}", event: "{{event}}", total: "{{total}}" } } }
  ], edges: [{ source: "webhook", target: "transform" }, { source: "transform", target: "http" }]
};
