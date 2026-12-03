import 'dotenv/config';
import { FOCUS_ORIGIN } from './company-checks/company-checks.types.js';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { NodeSDK } from '@opentelemetry/sdk-node';
import {
  loadTelemetryConfig,
  signalEndpoint,
} from './telemetry/telemetry.config.js';

let telemetrySdk: NodeSDK | undefined;

export function startTelemetry(): void {
  const config = loadTelemetryConfig(process.env);
  if (!config.enabled) {
    return;
  }

  telemetrySdk = new NodeSDK({
    serviceName: config.serviceName,
    traceExporter: new OTLPTraceExporter({
      url: signalEndpoint(config.exporterEndpoint, 'traces'),
    }),
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({
        url: signalEndpoint(config.exporterEndpoint, 'metrics'),
      }),
      exportIntervalMillis: config.metricExportIntervalMs,
    }),
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': { enabled: false },
        // Search terms can contain customer names, contacts or document data.
        '@opentelemetry/instrumentation-http': {
          startIncomingSpanHook: () => ({ 'url.query': '' }),
        },
        '@opentelemetry/instrumentation-undici': {
          // Company registry identifiers and provider credentials are not exported.
          ignoreRequestHook: (request) => request.origin === FOCUS_ORIGIN,
        },
        '@opentelemetry/instrumentation-pg': {
          enhancedDatabaseReporting: false,
        },
      }),
    ],
  });

  telemetrySdk.start();
}

export async function stopTelemetry(): Promise<void> {
  await telemetrySdk?.shutdown();
  telemetrySdk = undefined;
}
