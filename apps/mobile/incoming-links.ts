import {
  campaignLinks,
  createOrzellShareLink,
  type PublishedShareService,
} from "@beauty-platform/types";

export type IncomingServiceLink = NonNullable<
  ReturnType<typeof campaignLinks.parseCampaignLink>
>;
type LinkSource = {
  getInitialURL(): Promise<string | null>;
  addEventListener(
    type: "url",
    listener: (event: { url: string }) => void,
  ): { remove(): void };
};
export function subscribeServiceLinks(
  source: LinkSource,
  origin: string,
  open: (link: IncomingServiceLink) => void,
) {
  let active = true;
  let received = false;
  function receive(url: string) {
    const link = campaignLinks.parseCampaignLink(url, origin);
    if (link && active) {
      received = true;
      open(link);
    }
  }
  const subscription = source.addEventListener("url", ({ url }) =>
    receive(url),
  );
  void source.getInitialURL().then(
    (url) => {
      if (url && !received) receive(url);
    },
    () => {},
  );
  return () => {
    active = false;
    subscription.remove();
  };
}

export function browserServiceLink(origin: string, link: IncomingServiceLink) {
  const { target, token } = link;
  const url = new URL(
    token
      ? campaignLinks.campaignShareLink(origin, target, token)
      : createOrzellShareLink(origin, target),
  );
  url.pathname = "/book/service";
  return url.href;
}

export function nativeServiceTarget(
  link: IncomingServiceLink,
  publication: PublishedShareService,
) {
  const { target, token } = link;
  return !token &&
    !target.resultId &&
    publication.business.id === target.businessId &&
    publication.service.id === target.serviceId &&
    publication.locations.length > 0 &&
    publication.professionals.some(
      ({ id }) => !target.professionalId || id === target.professionalId,
    )
    ? target
    : null;
}
