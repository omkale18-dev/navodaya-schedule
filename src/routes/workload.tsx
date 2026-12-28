import { createFileRoute } from "@tanstack/react-router";
import { SavedScheduleView } from "@/components/SavedScheduleView";
export const Route=createFileRoute("/workload")({component:()=> <SavedScheduleView mode="workload"/>});
