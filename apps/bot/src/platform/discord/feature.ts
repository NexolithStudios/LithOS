import type {
  AutocompleteInteraction,
  ChatInputCommandInteraction,
  ContextMenuCommandBuilder,
  MessageComponentInteraction,
  MessageContextMenuCommandInteraction,
  ModalSubmitInteraction,
  SlashCommandBuilder,
  UserContextMenuCommandInteraction,
} from "discord.js";
import type { Answerable } from "./answer.ts";

export interface Choice {
  readonly name: string;
  readonly value: string;
}

export interface Command {
  readonly data: Pick<SlashCommandBuilder, "name" | "toJSON">;
  execute(interaction: ChatInputCommandInteraction<"cached">): Promise<void>;
  /** What Discord offers while someone types in an option. */
  autocomplete?(interaction: AutocompleteInteraction<"cached">): Promise<readonly Choice[]>;
}

/** A command in the menu that opens with a right click, or a long press, on a message. */
export interface MessageCommand {
  readonly data: Pick<ContextMenuCommandBuilder, "name" | "toJSON">;
  execute(interaction: MessageContextMenuCommandInteraction<"cached">): Promise<void>;
}

/** The same for the menu of a member. */
export interface UserCommand {
  readonly data: Pick<ContextMenuCommandBuilder, "name" | "toJSON">;
  execute(interaction: UserContextMenuCommandInteraction<"cached">): Promise<void>;
}

/** A button or a menu. A custom ID such as `task.done:7` calls the component `task.done` with "7". */
export interface Component {
  readonly id: string;
  execute(
    interaction: MessageComponentInteraction<"cached">,
    ...args: (string | undefined)[]
  ): Promise<void>;
}

/** Handles a form that was sent. Its custom ID works like that of a component. */
export interface Form {
  readonly id: string;
  execute(
    interaction: ModalSubmitInteraction<"cached">,
    ...args: (string | undefined)[]
  ): Promise<void>;
}

/** Also works in direct messages, where there is no server and no member. */
export interface AnywherePart {
  /** The name of a command, or the start of a custom ID. */
  readonly id: string;
  /** Only commands have this. */
  readonly data?: Command["data"];
  execute(interaction: Answerable, ...args: (string | undefined)[]): Promise<void>;
}

/** Everything that one part of the bot answers to. */
export interface Feature {
  readonly commands?: readonly Command[];
  readonly messageCommands?: readonly MessageCommand[];
  readonly userCommands?: readonly UserCommand[];
  readonly components?: readonly Component[];
  readonly forms?: readonly Form[];
  readonly anywhere?: readonly AnywherePart[];
}
