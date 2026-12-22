"""Switch "EMS Abwesend": nobody is home, the plan expects the measured base load instead of the profile."""

from __future__ import annotations

from typing import Any

from homeassistant.components.switch import SwitchEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.util import dt as dt_util

from .entity import ExecutorEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    async_add_entities([AwaySwitch(entry.runtime_data.executor)])


class AwaySwitch(ExecutorEntity, SwitchEntity):
    """While on, the plan expects the consumption measured in the last hours (`rechnet_mit_w`) instead of
    the load profile, and the profile does not learn. Can be switched by a holiday automation."""

    _attr_name = "EMS Abwesend"
    _attr_unique_id = "ems_abwesend"
    entity_id = "switch.ems_abwesend"
    _attr_icon = "mdi:home-export-outline"

    @property
    def is_on(self) -> bool:
        return self.executor.away

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        since = self.executor.away_since
        return {
            "rechnet_mit_w": round(self.executor.settings.away_load_w(dt_util.now())),
            "seit": since.isoformat() if since else None,
        }

    async def async_turn_on(self, **kwargs: Any) -> None:
        await self.executor.set_away(True)

    async def async_turn_off(self, **kwargs: Any) -> None:
        await self.executor.set_away(False)
