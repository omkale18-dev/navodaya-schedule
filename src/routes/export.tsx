import { createFileRoute, redirect } from "@tanstack/react-router";
// Old bookmarks continue to work; downloads now live with their actual workloads.
export const Route=createFileRoute("/export")({beforeLoad:()=>{throw redirect({to:"/workload"});}});
