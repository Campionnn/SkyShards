import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ButtonLink, cn, KitButton, Spinner, surface } from "../../components/ui";
import { DiscordIcon } from "../../components/ui/BrandIcons";
import { usePageHead } from "../shard/pageHead";
import { parseAuthHash, setToken, startLogin } from "./authService";
import { CALLBACK_TEXT, callbackView } from "./callbackView";

/**
 * /auth/callback (D16; RR-11): SkyShards-API sends the browser here after Discord with `#token=…&return=…` or
 * `#auth_error=…&return=…` (a fragment, so the token never reaches a server log). Stores the token and goes straight back
 * to where the login started (replacing this page in the history); the report dialog reopens there from its draft, which
 * this page never touches. The fragment is always cleared from the address bar. noindex (static HTML and while shown).
 */
/**
 * The fragment the login came back with. index.html's first inline script moves it out of the address bar into
 * `window.__ssAuthHash` before analytics and the ad scripts load (they read location.href; Prebid sends it to ad
 * exchanges), so the token is never visible to them. Read here (pure: StrictMode may call a state initializer twice),
 * dropped by the effect below.
 */
type AuthHashWindow = Window & { __ssAuthHash?: string };
const authHash = (): string => (window as AuthHashWindow).__ssAuthHash ?? window.location.hash;

export const AuthCallbackPage = () => {
  const navigate = useNavigate();
  const [view] = useState(() => callbackView(typeof window === "undefined" ? null : parseAuthHash(authHash())));
  usePageHead({ title: null, canonical: null, noindex: true });

  useEffect(() => {
    // Never leave a token (or an error code) in the address bar, the history or a global.
    delete (window as AuthHashWindow).__ssAuthHash;
    if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }, []);

  useEffect(() => {
    if (view.kind !== "login") return;
    setToken(view.token);
    navigate(view.returnPath, { replace: true });
  }, [view, navigate]);

  if (view.kind === "login")
    return (
      <div role="status" className="flex items-center justify-center gap-2 py-16">
        <Spinner className="size-4 text-go-fg" />
        <h1 className="text-body font-normal text-fg-body">{CALLBACK_TEXT.loggingIn}</h1>
      </div>
    );

  return (
    <div className={cn(surface.card, "mx-auto my-12 max-w-md space-y-3 p-5")}>
      <h1 className="text-title text-fg">{view.title}</h1>
      <p className="text-body text-fg-body">{view.message}</p>
      <div className="flex flex-wrap gap-2">
        {/* One Discord button, only where a new login can help; "Go back" is then the secondary. */}
        {view.kind === "error" && view.retry && (
          <KitButton variant="discord" size="md" onClick={() => startLogin(view.returnPath)} className="pointer-coarse:h-11">
            <DiscordIcon aria-hidden className="pointer-events-none" />
            {CALLBACK_TEXT.tryAgain}
          </KitButton>
        )}
        <ButtonLink to={view.back.to} state={view.back.state} variant="neutral" size="md" className="pointer-coarse:h-11">
          {view.back.label}
        </ButtonLink>
      </div>
    </div>
  );
};
