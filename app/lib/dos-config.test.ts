import { expect, it } from "vitest";
import { DOSBOX_CONF, configVersionFromEtag, getDosboxConfEtag } from "./dos-config";
import { DEFAULT_CYCLES } from "./cpu-cycles";

it("uses DOSBox-X CPU, memory, video and sound settings without a second AUTOEXEC", () => {
  expect(DOSBOX_CONF).toContain("[dosbox]\nmemsize=16\nmachine=svga_s3");
  expect(DOSBOX_CONF).toContain(`[cpu]\ncycles=fixed ${DEFAULT_CYCLES}`);
  expect(DOSBOX_CONF).toContain("[dos]\nxms=true\nems=true\numb=true");
  expect(DOSBOX_CONF).toContain("[sblaster]\nsbtype=sb16\nsbbase=220\nirq=7\ndma=1\nhdma=5\noplmode=auto");
  expect(DOSBOX_CONF.split("[autoexec]")).toHaveLength(2);
  expect(DOSBOX_CONF.split("[autoexec]")[1].trim()).toBe("@cls");
  expect(configVersionFromEtag(getDosboxConfEtag())).toMatch(/^[a-f0-9]{32}$/);
});
