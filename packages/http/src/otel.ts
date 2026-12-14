import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
  type Attributes,
} from "@opentelemetry/api";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  AlwaysOnSampler,
  BatchSpanProcessor,
  type SpanProcessor,
} from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

type Env = Record<string, string | undefined>;

let provider: NodeTracerProvider | undefined;

// Resolves the OpenTelemetry service.name from environment variables. On Cloud Run, a job sets
// CLOUD_RUN_JOB and a service sets K_SERVICE; check both before JOB_NAME so a quick-mode agent
// service reports its own service name rather than its job's name or the generic fallback.
export const resolveServiceName = (env: Env = process.env): string =>
  env.OTEL_SERVICE_NAME || env.CLOUD_RUN_JOB || env.K_SERVICE || env.JOB_NAME || "stage-agents";

// Matches `@google/adk`'s span content capture rule (`SPAN_ONLY` or `SPAN_AND_EVENT`).
export const capturesSpanContent = (env: Env = process.env): boolean => {
  const mode = (env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT ?? "").trim().toUpperCase();
  return mode === "SPAN_ONLY" || mode === "SPAN_AND_EVENT";
};

// Registers an OTLP trace exporter when OTEL_EXPORTER_OTLP_ENDPOINT (or the traces-specific
// endpoint) is set, and does nothing otherwise. The exporter reads its URL and headers from
// the standard OTEL_EXPORTER_OTLP_* variables.
//
// This must run before `@google/adk` is imported: ADK creates its tracer when it loads, and
// a tracer created before a provider is registered never records. (ADK's own
// `maybeSetOtelProviders` lives inside ADK, so it can only run after that import.)
export const setupTelemetry = (
  env: Env = process.env,
  spanProcessors: SpanProcessor[] = [new BatchSpanProcessor(new OTLPTraceExporter())],
) => {
  if (!env.OTEL_EXPORTER_OTLP_ENDPOINT && !env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) return;
  provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      "service.name": resolveServiceName(env),
    }),
    // Always record spans regardless of a caller's `-00` traceparent flag, and cap attribute
    // values so large prompt/reply captures cannot bloat BatchSpanProcessor memory.
    sampler: new AlwaysOnSampler(),
    spanLimits: { attributeValueLengthLimit: 32_768 },
    spanProcessors,
  });
  // Propagate W3C trace context only (`traceparent`, `tracestate`); never extract or forward `baggage`.
  provider.register({ propagator: new W3CTraceContextPropagator() });
};

// Jobs end with process.exit, which would drop batched spans: flush first.
export const flushTelemetry = () =>
  provider?.forceFlush().catch((err) => console.error("Failed to flush telemetry", err));

// Shuts down the registered provider (if any) and clears global OpenTelemetry state.
export const shutdownTelemetry = async () => {
  const current = provider;
  provider = undefined;
  await current?.shutdown().catch(() => {});
  trace.disable();
  context.disable();
  propagation.disable();
};

// Returns a shallow copy of `headers` with W3C trace context (`traceparent`, `tracestate`)
// injected from the active span, if any.
export const injectTraceHeaders = (
  headers: Record<string, string> = {},
): Record<string, string> => {
  const out = { ...headers };
  propagation.inject(context.active(), out);
  return out;
};

// Runs a job as the root span of one trace (or as a child of an incoming W3C `traceparent` when
// `headers` are supplied, such as on the quick-mode HTTP handler), so the Firestore calls around
// ADK's own `invocation` span join it instead of each starting a trace. A non-zero exit code or a
// throw marks the span as failed.
export const traceJob = (
  name: string,
  run: () => Promise<number>,
  headers?: Headers | Record<string, string | undefined>,
): Promise<number> => {
  const parent = headers
    ? propagation.extract(
        ROOT_CONTEXT,
        headers instanceof Headers ? Object.fromEntries(headers) : headers,
      )
    : context.active();
  return trace.getTracer("stage").startActiveSpan(name, {}, parent, async (span) => {
    try {
      const code = await run();
      if (code !== 0) span.setStatus({ code: SpanStatusCode.ERROR, message: `exit code ${code}` });
      return code;
    } catch (err) {
      span.recordException(err as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw err;
    } finally {
      span.end();
    }
  });
};

// Adds attributes to the running job span; a no-op when there is none.
export const annotateJob = (attributes: Attributes) =>
  trace.getActiveSpan()?.setAttributes(attributes);
