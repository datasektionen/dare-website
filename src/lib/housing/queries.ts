import { queryOptions } from "@tanstack/react-query"
import { getBoard, getHistory } from "./functions"

export const boardQuery = queryOptions({
  queryKey: ["housing", "board"],
  queryFn: () => getBoard(),
  // Kept fresh by the live stream instead.
  staleTime: Number.POSITIVE_INFINITY,
})

export const historyQuery = queryOptions({
  queryKey: ["housing", "history"],
  queryFn: () => getHistory(),
})
