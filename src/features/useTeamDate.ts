import { useEffect, useState } from "react";
import { localGolfDate } from "../domain/golf/values";

export function useTeamDate(timeZone: string) {
  const [today, setToday] = useState(() => localGolfDate(new Date(), timeZone));
  useEffect(() => {
    const update = () => setToday(localGolfDate(new Date(), timeZone));
    const timer = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [timeZone]);
  return today;
}
