import { afterEach, expect, test } from "bun:test";

import { propagation, trace } from "@opentelemetry/api";
import { InMemorySpanExporter, SimpleSpanProcessor } from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

import {
  annotateJob,
  capturesSpanContent,
  flushTelemetry,
  injectTraceHeaders,
  resolveServiceName,
  setupTelemetry,
  shutdownTelemetry,
  traceJob,
} from "./otel";

afterEach(async () => {
  await shutdownTelemetry();
});

test("without an endpoint nothing is registered and flushing is a no-op", async () => {
  setupTelemetry({});
  expect(trace.getTracerProvider().constructor.name).toBe("ProxyTracerProvider");
  expect(await flushTelemetry()).toBeUndefined();
});

test("a traces endpoint registers a recording tracer provider", () => {
  setupTelemetry({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://localhost:1/v1/traces" }, []);
  expect(trace.getTracer("t").startSpan("s").isRecording()).toBe(true);
});

test("resolveServiceName prefers OTEL_SERVICE_NAME, then CLOUD_RUN_JOB, then K_SERVICE, then JOB_NAME", () => {
  expect(resolveServiceName({})).toBe("stage-agents");
  expect(resolveServiceName({ JOB_NAME: "job-name" })).toBe("job-name");
  expect(resolveServiceName({ K_SERVICE: "svc-name", JOB_NAME: "job-name" })).toBe("svc-name");
  expect(
    resolveServiceName({ CLOUD_RUN_JOB: "run-job", K_SERVICE: "svc-name", JOB_NAME: "job-name" }),
  ).toBe("run-job");
  expect(
    resolveServiceName({
      OTEL_SERVICE_NAME: "explicit",
      CLOUD_RUN_JOB: "run-job",
      K_SERVICE: "svc-name",
    }),
  ).toBe("explicit");
});

test("capturesSpanContent matches ADK span capture modes", () => {
  expect(capturesSpanContent({})).toBe(false);
  expect(capturesSpanContent({ OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: "true" })).toBe(
    false,
  );
  expect(
    capturesSpanContent({ OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: "EVENT_ONLY" }),
  ).toBe(false);
  expect(
    capturesSpanContent({ OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: "SPAN_ONLY" }),
  ).toBe(true);
  expect(
    capturesSpanContent({ OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT: "span_and_event" }),
  ).toBe(true);
});

test("traceJob returns the exit code and runs without a provider", async () => {
  expect(await traceJob("job", async () => 3)).toBe(3);
  await expect(
    traceJob("job", async () => {
      throw new Error("boom");
    }),
  ).rejects.toThrow("boom");
  expect(annotateJob({ a: 1 })).toBeUndefined();
});

test("traceJob continues an incoming traceparent and injectTraceHeaders propagates it", async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
  provider.register();
  const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
  const parentId = "00f067aa0ba902b7";
  let outbound: Record<string, string> = {};
  await traceJob(
    "agent_job",
    async () => {
      outbound = injectTraceHeaders({ "content-type": "application/json" });
      return 0;
    },
    new Headers({ traceparent: `00-${traceId}-${parentId}-01` }),
  );
  const [span] = exporter.getFinishedSpans();
  expect(span!.spanContext().traceId).toBe(traceId);
  expect(span!.parentSpanContext?.spanId).toBe(parentId);
  expect(outbound["content-type"]).toBe("application/json");
  expect(outbound.traceparent).toBe(`00-${traceId}-${span!.spanContext().spanId}-01`);
  await provider.shutdown();
});

test("setupTelemetry still records spans when an incoming traceparent has sampled flag 00 and does not forward baggage", async () => {
  setupTelemetry({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://localhost:1/v1/traces" }, []);
  expect(propagation.fields()).toEqual(["traceparent", "tracestate"]);
  const traceId = "4bf92f3577b34da6a3ce929d0e0e4736";
  const parentId = "00f067aa0ba902b7";
  let recording = false;
  let outbound: Record<string, string> = {};
  await traceJob(
    "agent_job",
    async () => {
      recording = trace.getActiveSpan()?.isRecording() ?? false;
      outbound = injectTraceHeaders();
      return 0;
    },
    new Headers({
      traceparent: `00-${traceId}-${parentId}-00`,
      baggage: "secret=should-not-forward",
    }),
  );
  expect(recording).toBe(true);
  expect(outbound.traceparent).toMatch(new RegExp(`^00-${traceId}-[0-9a-f]{16}-01$`));
  expect(outbound.baggage).toBeUndefined();
});

test("setupTelemetry bounds span attribute value lengths", () => {
  setupTelemetry({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: "http://localhost:1/v1/traces" }, []);
  const span = trace.getTracer("t").startSpan("s") as unknown as {
    setAttribute: (k: string, v: string) => void;
    attributes: Record<string, unknown>;
    end: () => void;
  };
  span.setAttribute("large", "x".repeat(40_000));
  expect(String(span.attributes.large).length).toBeLessThanOrEqual(32_768);
  span.end();
});
