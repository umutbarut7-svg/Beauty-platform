// Single platform-independent financial contract.
import { financialForecast } from "@beauty-platform/types";
export const { FORECAST_HORIZONS, parseForecast, readForecast } =
  financialForecast;
export type ForecastHorizon = financialForecast.ForecastHorizon;
export type Forecast = financialForecast.Forecast;
