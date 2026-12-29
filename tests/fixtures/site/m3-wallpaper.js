(() => {
  const root = document.documentElement;
  const layers = ["a", "b"].map((slot) => {
    const existing = document.getElementById(`m3-wp-layer-${slot}`);
    if (existing) return existing;
    const layer = document.createElement("div");
    layer.id = `m3-wp-layer-${slot}`;
    layer.className = "m3-wp-layer";
    root.append(layer);
    return layer;
  });
  fetch(new URL("m3-wallpaper-config.json", document.baseURI))
    .then((response) => response.json())
    .then((config) => {
      let index = 0;
      let active = 0;
      const show = () => {
        layers[active].style.backgroundImage = `url("${config.images[index]}")`;
        layers[active].classList.add("is-active");
        layers[1 - active].classList.remove("is-active");
        active = 1 - active;
        index = (index + 1) % config.images.length;
      };
      show();
      setInterval(show, config.intervalSeconds * 1000);
    });
})();
