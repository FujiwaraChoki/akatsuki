// Every page of Settings but the first: `/settings/memory`, `/settings/rule?id=...`.
import { Redirect, useLocalSearchParams } from "expo-router";
import type { ComponentType } from "react";
import {
  AccountScreen,
  AccountsScreen,
  AddressScreen,
  AddScreen,
  OtherScreen,
  PhotosScreen,
} from "../../../ui-focus/settings/Accounts";
import { HelpScreen } from "../../../ui-focus/settings/Help";
import { LabelScreen, LabelsScreen } from "../../../ui-focus/settings/Labels";
import { KnowScreen, MemoryScreen } from "../../../ui-focus/settings/Memory";
import { ProviderScreen, TasksScreen } from "../../../ui-focus/settings/Provider";
import { PeopleScreen, RuleScreen, RulesScreen } from "../../../ui-focus/settings/Rules";
import { SnippetScreen, SnippetsScreen } from "../../../ui-focus/settings/Snippets";
import { WritingScreen } from "../../../ui-focus/settings/Writing";
import { DevicesScreen, NameScreen } from "../../../ui-focus/settings/You";

const PAGES: Record<string, ComponentType> = {
  ai: WritingScreen,
  provider: ProviderScreen,
  tasks: TasksScreen,
  memory: MemoryScreen,
  know: KnowScreen,
  snippets: SnippetsScreen,
  snippet: SnippetScreen,
  accounts: AccountsScreen,
  account: AccountScreen,
  address: AddressScreen,
  add: AddScreen,
  other: OtherScreen,
  photos: PhotosScreen,
  labels: LabelsScreen,
  label: LabelScreen,
  rules: RulesScreen,
  rule: RuleScreen,
  people: PeopleScreen,
  devices: DevicesScreen,
  name: NameScreen,
  help: HelpScreen,
};

export default function SettingsPage() {
  const { page } = useLocalSearchParams<{ page: string }>();
  const Screen = Object.hasOwn(PAGES, page) ? PAGES[page] : undefined;
  return Screen ? <Screen /> : <Redirect href="/settings" />;
}
