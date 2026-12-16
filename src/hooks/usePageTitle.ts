import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { titleForPath } from "../seo/routes";

/** Keeps `document.title` = the current route's title in src/seo/routes.ts (the same one its static HTML has). */
export const usePageTitle = (): void => {
  const { pathname } = useLocation();

  useEffect(() => {
    document.title = titleForPath(pathname);
  }, [pathname]);
};
