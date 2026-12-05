import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { DataService } from "../services";
import { preloadShardIcons } from "../utilities";

/** Routes that show shard icons right away. Content pages (Guide, About, Contact, Privacy) don't. */
const SHARD_ROUTES = new Set(["/", "/recipes", "/shards", "/profits", "/fusion-lines"]);

/**
 * Kicks off shard-icon cache warming once per session, on the first visit to a route that shows
 * shards: loading the shard list (fusion-data.json, rates.json) and 300+ icons costs ~7 MB, which a
 * visitor who only reads the Guide or the privacy policy shouldn't pay. Ids come from the shard data
 * the app already loads and caches, so the icon list cannot drift from the shards that exist.
 */
export const useShardIconPreload = () => {
  const { pathname } = useLocation();
  const wanted = SHARD_ROUTES.has(pathname.replace(/\/+$/, "") || "/");

  useEffect(() => {
    if (!wanted) return;
    DataService.getInstance()
      .loadShards()
      .then((shards) => preloadShardIcons(shards.map((shard) => shard.id)))
      .catch((error) => console.error("Failed to preload shard icons:", error));
  }, [wanted]);
};
