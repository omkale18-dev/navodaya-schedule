import { createFileRoute } from "@tanstack/react-router";
import { SavedScheduleView } from "@/components/SavedScheduleView";
export const Route=createFileRoute("/workload")({validateSearch:(s:Record<string,unknown>):{version?:string}=>({version:typeof s.version==="string"?s.version:undefined}),component:Workload});

function Workload(){const {version}=Route.useSearch();return <SavedScheduleView key={version??""} mode="workload" initialVersion={version}/>;}
