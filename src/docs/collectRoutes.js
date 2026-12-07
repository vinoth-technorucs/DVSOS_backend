const AUTH_HANDLER_NAMES = new Set(['authenticate', 'authMiddleware']);

const layerRequiresAuth = (layer) => {
  const name = layer && layer.handle && layer.handle.name;
  return AUTH_HANDLER_NAMES.has(name);
};

const mountPathFromLayer = (layer) => {
  if (!layer || !layer.regexp || layer.regexp.fast_slash) {
    return '';
  }

  const keys = [...(layer.keys || [])];
  let source = layer.regexp.source;
  source = source.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '');
  source = source.replace(/\(\?:\\\/\(\[\^\/\]\+\?\)\)/g, () => {
    const key = keys.shift();
    return `/:${key ? key.name : 'param'}`;
  });
  source = source.replace(/\\\//g, '/');

  if (!source.startsWith('/')) {
    source = `/${source}`;
  }

  return source === '/' ? '' : source;
};

const joinPaths = (prefix, routePath) => {
  const left = String(prefix || '').replace(/\/$/, '');

  if (!routePath || routePath === '/') {
    return left || '/';
  }

  const right = routePath.startsWith('/') ? routePath : `/${routePath}`;
  return `${left}${right}`;
};

const routeRequiresAuth = (route) => {
  return (route.stack || []).some((layer) => layerRequiresAuth(layer));
};

const collectRoutes = (router, prefix = '', inheritedAuth = false) => {
  const routes = [];
  const stack = router && Array.isArray(router.stack) ? router.stack : [];
  let routerAuth = inheritedAuth;

  stack.forEach((layer) => {
    if (layer.route) {
      const path = joinPaths(prefix, layer.route.path);
      const secured = routerAuth || routeRequiresAuth(layer.route);
      const methods = Object.keys(layer.route.methods || {}).filter((method) => layer.route.methods[method]);

      methods.forEach((method) => {
        if (method === '_all') {
          return;
        }

        routes.push({
          method: method.toLowerCase(),
          path,
          secured
        });
      });
      return;
    }

    if (layer.name === 'router' && layer.handle && layer.handle.stack) {
      const nextPrefix = joinPaths(prefix, mountPathFromLayer(layer));
      routes.push(...collectRoutes(layer.handle, nextPrefix, routerAuth || layerRequiresAuth(layer)));
      return;
    }

    if (layerRequiresAuth(layer)) {
      routerAuth = true;
    }
  });

  return routes;
};

module.exports = {
  collectRoutes
};
