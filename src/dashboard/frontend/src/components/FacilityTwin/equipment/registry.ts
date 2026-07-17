/**
 * Type -> component lookup for simulated equipment. Phase 4 built 3 types
 * (tank/conveyor/pump) to prove the pattern; Phase 7 adds the remaining 11,
 * completing the full EquipmentType union. Partial<Record<...>> is kept
 * (rather than switching to a full Record) even though every member is now
 * registered — it's still the correct type for "a lookup that might not
 * have every key," and switching to Record<EquipmentType, ...> would only
 * matter if TS could statically prove exhaustiveness here, which it can't
 * (the object literal below is checked structurally either way).
 */
import { ComponentType } from "react";
import { EquipmentInstanceDef, EquipmentType } from "../data/facilityLayout";
import { EquipmentRuntimeState } from "../store/facilityStore";
import Tank from "./types/Tank";
import Conveyor from "./types/Conveyor";
import Pump from "./types/Pump";
import Motor from "./types/Motor";
import Valve from "./types/Valve";
import Pipe from "./types/Pipe";
import ElectricalPanel from "./types/ElectricalPanel";
import Boiler from "./types/Boiler";
import HeatExchanger from "./types/HeatExchanger";
import Silo from "./types/Silo";
import StorageTank from "./types/StorageTank";
import RobotArm from "./types/RobotArm";
import PackagingMachine from "./types/PackagingMachine";
import MixingTank from "./types/MixingTank";

export interface EquipmentProps {
  instance: EquipmentInstanceDef;
  runtimeState: EquipmentRuntimeState;
}

export const EQUIPMENT_REGISTRY: Partial<Record<EquipmentType, ComponentType<EquipmentProps>>> = {
  tank: Tank,
  conveyor: Conveyor,
  pump: Pump,
  motor: Motor,
  valve: Valve,
  pipe: Pipe,
  electrical_panel: ElectricalPanel,
  boiler: Boiler,
  heat_exchanger: HeatExchanger,
  silo: Silo,
  storage_tank: StorageTank,
  robot_arm: RobotArm,
  packaging_machine: PackagingMachine,
  mixing_tank: MixingTank,
};
