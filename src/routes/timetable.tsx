import { createFileRoute } from "@tanstack/react-router";
import { SavedScheduleView } from "@/components/SavedScheduleView";
export const Route=createFileRoute("/timetable")({component:()=> <SavedScheduleView mode="timetable"/>});
