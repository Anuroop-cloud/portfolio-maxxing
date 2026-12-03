import raw from "../../shared/portfolio.json";
import type { PortfolioContent } from "./types";

/** Shipped defaults: what the site shows before the API answers, or if it is unreachable. */
export const defaultContent = raw as PortfolioContent;
