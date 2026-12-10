// What a scrape of the default registry reads for one family. Every metric is process-global,
// so a test reads it before and after and asserts the difference.
import { register, type MetricObjectWithValues, type MetricValueWithName } from "@prometheus-io/client";
import "../../server/shared/metrics.ts";

/** The sum over the samples whose labels include `labels`; a histogram's is its `_count`. */
export async function scraped(name: string, labels: Record<string, string> = {}): Promise<number> {
  const metric = register.getSingleMetric(name);
  if (!metric) throw new Error(`no metric named ${name}`);
  const { type, values } = (await metric.get()) as MetricObjectWithValues<MetricValueWithName<string>>;
  return values
    .filter((v) => type !== "histogram" || v.metricName === `${name}_count`)
    .filter((v) => Object.entries(labels).every(([k, want]) => String((v.labels as Record<string, unknown>)[k]) === want))
    .reduce((sum, v) => sum + v.value, 0);
}
