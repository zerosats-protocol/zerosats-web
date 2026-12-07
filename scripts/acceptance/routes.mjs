export function appEntryUrl(baseUrl, locale, hashRoutes) {
  const normalizedBaseUrl = baseUrl.replace(/\/$/, '');
  if (hashRoutes) return `${normalizedBaseUrl}/#/${locale}`;
  return `${normalizedBaseUrl}/${locale}`;
}

export function appRouteHref(locale, route, hashRoutes) {
  const routeSuffix = route ? `/${route}` : '';
  const pathname = `/${locale}${routeSuffix}`;
  return hashRoutes ? `#${pathname}` : pathname;
}

export async function navigateInApp(page, locale, route, hashRoutes) {
  const href = appRouteHref(locale, route, hashRoutes);
  const routeLinks = page.locator(`a[href="${href}"]:visible`);
  const routeLinkCount = await routeLinks.count();
  if (routeLinkCount > 0) {
    await routeLinks.first().click();
    return;
  }

  if (route === 'status') {
    const statusLabel = locale === 'en' ? 'Network status' : '网络状态';
    const footerButtons = page.locator('footer').getByRole('button', {
      name: new RegExp(`^${escapeRegExp(statusLabel)}\\s*↗$`),
    });
    await clickFirstIfPresent(footerButtons, 'network status');
    return;
  }

  if (route === 'node' || route === 'referral') {
    const label = route === 'node'
      ? (locale === 'en' ? 'Run a node' : '运行节点')
      : (locale === 'en' ? 'Referral' : '引荐');
    const footerButtons = page.locator('footer').getByRole('button', {
      name: new RegExp(`^${escapeRegExp(label)}\\s*↗$`),
    });
    await clickFirstIfPresent(footerButtons, label);
    return;
  }

  throw new Error(`No visible in-app navigation control found for ${href}.`);
}

async function clickFirstIfPresent(locator, label) {
  const count = await locator.count();
  if (count === 0) throw new Error(`Navigation button not found: ${label}.`);
  await locator.first().click();
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
