/* One interruptible height animation for native details and paper panels.
 * Measure real content height rather than animating an arbitrary max-height. */
(function () {
  "use strict";
  const controllers = new WeakMap();
  const active = new Set();
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  const easing = "cubic-bezier(0.3, 0.08, 0.25, 1)";

  function create(element, body, options) {
    if (controllers.has(element)) return controllers.get(element);
    let desiredOpen = options.isOpen();
    let heightAnimation = null;
    let bodyAnimation = null;
    let measuredBodyHeight = 0;
    let generation = 0;

    function cancel() {
      generation += 1;
      if (heightAnimation) heightAnimation.cancel();
      if (bodyAnimation) bodyAnimation.cancel();
      heightAnimation = bodyAnimation = null;
      active.delete(controller);
    }

    function finish() {
      cancel();
      options.setOpen(desiredOpen);
      element.style.height = "";
      element.classList.remove("is-animating", "is-closing");
      options.sync(desiredOpen);
    }

    function setOpen(open, animate = true) {
      if (!animate || media.matches) {
        desiredOpen = open;
        finish();
        return;
      }
      // Sample the running animation before cancelling it so a second click
      // reverses from the current height and opacity.
      const startHeight = element.getBoundingClientRect().height;
      const startOpacity = options.isOpen() ? parseFloat(getComputedStyle(body).opacity) || 0 : 0;
      cancel();
      desiredOpen = open;
      options.sync(open);

      // Keep content in layout during collapse, and clip it to the animated box.
      options.setOpen(true);
      element.classList.add("is-animating");
      element.classList.toggle("is-closing", !open);
      element.style.height = "auto";
      const endHeight = open ? element.getBoundingClientRect().height : options.closedHeight();
      measuredBodyHeight = body.offsetHeight;
      const distance = Math.abs(endHeight - startHeight);
      if (distance < 0.5) {
        finish();
        return;
      }
      element.style.height = `${startHeight}px`;
      const duration = Math.min(420, 170 + Math.sqrt(distance) * 10);
      const token = generation;
      heightAnimation = element.animate([{ height: `${startHeight}px` }, { height: `${endHeight}px` }], { duration, easing, fill: "both" });
      bodyAnimation = body.animate([{ opacity: startOpacity }, { opacity: open ? 1 : 0 }], {
        duration,
        easing,
        fill: "both",
      });
      active.add(controller);
      heightAnimation.onfinish = () => {
        if (token === generation) finish();
      };
    }

    const controller = {
      setOpen,
      toggle: () => setOpen(!desiredOpen),
      finish,
      get open() {
        return desiredOpen;
      },
    };
    controllers.set(element, controller);
    options.sync(desiredOpen);

    // Revealing a hidden panel also fires ResizeObserver. Only retarget if
    // the content actually changed since the opening measurement.
    if (window.ResizeObserver) {
      new ResizeObserver(() => {
        if (heightAnimation && desiredOpen && body.offsetHeight !== measuredBodyHeight) setOpen(true);
      }).observe(body);
    }
    return controller;
  }

  function enhanceDetails(details) {
    const summary = details.querySelector(":scope > summary");
    const body = Array.from(details.children).find((child) => child !== summary);
    if (!summary || !body) return;
    details.classList.add("smooth-disclosure");
    body.classList.add("smooth-disclosure-body");
    const controller = create(details, body, {
      isOpen: () => details.open,
      setOpen: (open) => {
        details.open = open;
      },
      closedHeight: () => {
        const style = getComputedStyle(details);
        const margins = getComputedStyle(summary);
        return (
          summary.getBoundingClientRect().height +
          parseFloat(style.paddingTop) +
          parseFloat(style.paddingBottom) +
          parseFloat(style.borderTopWidth) +
          parseFloat(style.borderBottomWidth) +
          parseFloat(margins.marginTop) +
          parseFloat(margins.marginBottom)
        );
      },
      sync: (open) => summary.setAttribute("aria-expanded", String(open)),
    });
    summary.addEventListener("click", (event) => {
      event.preventDefault();
      controller.toggle();
    });
    details.addEventListener("toggle", () => {
      if (!details.classList.contains("is-animating") && details.open !== controller.open) {
        controller.setOpen(details.open, false);
      }
    });
    return controller;
  }

  function enhanceTimeline(panel, trigger) {
    panel.hidden = true;
    return create(panel, panel.querySelector(".detail-card-inner"), {
      isOpen: () => !panel.hidden,
      setOpen: (open) => {
        panel.hidden = !open;
        panel.classList.toggle("active", open);
      },
      closedHeight: () => 0,
      sync: (open) => {
        panel.inert = !open;
        trigger.classList.toggle("active", open);
        trigger.setAttribute("aria-expanded", String(open));
      },
    });
  }

  function enhancePanel(panel, triggers) {
    const body = document.createElement("div");
    body.className = "smooth-disclosure-body";
    while (panel.firstChild) body.appendChild(panel.firstChild);
    panel.appendChild(body);
    panel.classList.add("smooth-paper-panel");
    const controller = create(panel, body, {
      isOpen: () => panel.classList.contains("open"),
      setOpen: (open) => panel.classList.toggle("open", open),
      closedHeight: () => 0,
      sync: (open) => {
        panel.setAttribute("aria-hidden", String(!open));
        panel.inert = !open;
        triggers.forEach((trigger) => trigger.setAttribute("aria-expanded", String(open)));
      },
    });
    return controller;
  }

  // Translation/resizing should never leave a panel at an obsolete height.
  window.addEventListener("resize", () => active.forEach((controller) => controller.finish()));
  document.addEventListener("site-language-changed", () => active.forEach((controller) => controller.finish()));
  media.addEventListener("change", () => active.forEach((controller) => controller.finish()));
  window.SiteDisclosure = {
    enhanceDetails,
    enhanceTimeline,
    enhancePanel,
    get: (element) => controllers.get(element),
    settle: () => active.forEach((controller) => controller.finish()),
  };
})();
