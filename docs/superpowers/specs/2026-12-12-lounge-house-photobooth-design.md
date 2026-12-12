# Lounge house: enter the cabin, photobooth inside

Status: approved by Rifky on 2026-12-12. Approach: a shared room behind the existing cabin door, entered with the same click action as the swing and the bench.

## Intent

The Lounge island is an outdoor place. Rifky wants to click the cabin door, go into a house, do something the island cannot do, and come back out onto the same island. The first indoor thing is a photobooth. People who are already on that island can come in too and stand in the character photo.

## Goals

- Click the cabin door. The avatar walks up to it, then you are in the house. Click the inner door, labelled Keluar, and you are back on the path in front of the cabin.
- Anyone already on the island can enter, up to the existing cap of 5 people. While someone is inside, their avatar is not standing on the island. Others who are inside see them in the room.
- The photobooth is clicked the same way. Foto karakter photographs the avatars standing on the booth mark, with the clothes and pose they have on. Foto kamera takes one still from the taker's own camera.
- Each picture can be downloaded. When a journal session exists, it can also be saved as a new draft entry in a book the taker chooses. The face picture is sent only when they press save.

## Non-goals

- Any other room, furniture, or indoor activity.
- A photo strip, a combined character-and-face image, or putting the real face on the avatar.
- Showing or sending the camera picture to other people, or storing either picture in the island snapshot.
- Enlarging the cabin, cutting a hole in its wall, or walking through the doorway without a click.
- Publishing the journal entry. Saving makes a draft.

## Anti-goals

- Copying the bench so closely that walking inside the room throws you out. The room is a place you walk around.
- A full-screen booth with no room. Guests would have nowhere to stand.

## Current behaviour

The cabin is a closed prop on the level shelf, with a door mesh (material `door`), a porch light, and the `cabin-walk` path. The walker treats cabin walls as obstacles and the cabin path as ground. The door is not an interactable. Interactables and their effects live in `shared/lounge-rules.json`. The swing and the bench are `occupy` actions: the menu walks you to the object, the room grants a slot, and walking or leaving sends `release`. A player holds at most one slot. The island room syncs presence as `{p, yaw, moving}` and occupancy with the player. The journal stores a photo only as an image block inside an entry (`POST /v1/journals/:id/entries`, then the existing media reserve and upload). Lounge itself works logged out. Visiting another island needs a journal login. Hiding the cabin in decor removes it. Saved islands keep their scene until the user chooses "Gunakan layout terbaru".

`git fetch` against GitHub failed in this session (public key denied), so this description is from the local `main` tree, not a proven fresh `origin/main`.

## Approaches

1. **Shared room behind the door (chosen).** The click completes, then the view cuts to a fixed room that is not part of the island snapshot. Guests who have entered see the same room and each other's avatars. The cabin mesh stays as it is. Old islands do not need a layout upgrade for the room to exist.
2. **Enlarge the cabin and walk through a hole.** Continuous walking, no cut. Rejected because the cabin is about two metres across, the open wall would show from the garden, and a click-then-transition was the interaction Rifky asked for. Saved layouts would also need "Gunakan layout terbaru".
3. **A booth screen with no room.** Rejected. Guests could not stand in the picture.

## How it works

### Door

The island door is an interactable named `cabin-door`, type `door`, action `enter`, effect `occupy`, five slots, the same cap as the island. The menu label is Masuk. The avatar walks to a reachable point in front of the door, as the bench does. If that point cannot be reached, the notice is "Pintu belum bisa dijangkau." When the room grants the slot, the view cuts to the house and the avatar stands inside, in front of the inner door, off the booth mark.

The inner door is only in the local room. Its action is Keluar. That clears the island-door slot the same way standing up from a bench sends `release`, then puts you on the cabin path outside. Walking inside the room does not send `release`. Taking another seat (the swing or a bench) is impossible from the room, because those objects are not there. Disconnecting releases the slot, as it does today.

People still outside do not draw an avatar for someone who holds the door slot. They do not see a ghost on the porch. People inside draw those avatars in the room and apply the same presence messages in room coordinates. Room coordinates stay within the existing ±100 presence limit.

A saved island whose door mesh was never named still works: a mesh under the cabin with material `door` is tagged `cabin-door`. If the cabin decor is off, there is no door and no way in. The room is not written into the island JSON and is not uploaded.

The worker already accepts an `occupy` action that is listed in the registry it was built with. Adding `enter` does not add a protocol or a new effect. The journal-api build that serves the room must include this registry or it will refuse the action as invalid. No other server change.

### Photobooth

The booth is a click target inside the room, with two local actions, Foto karakter and Foto kamera. Local actions are not sent to the room.

Foto karakter renders one still from a camera aimed at the booth mark. The still contains the avatars standing on that mark, local and remote, with their current look and pose, and without name labels. Anyone else in the room is outside that frame. If nobody is on the mark, the notice is "Berdiri di tanda dulu." and no picture is taken. Anyone inside may press it. The file stays with the person who pressed it.

Foto kamera asks for the device camera, keeps one frame, and stops the stream. If permission is refused, the notice says so and Foto karakter still works. The frame is the taker's face only. It is never sent over the island socket and never shown to anyone else.

Each successful still can be downloaded immediately. When the journal session exists, Simpan ke jurnal asks which book the taker can write in, then creates a draft entry in that book. The title is "Photobooth", the date is today in Asia/Jakarta, and the document is that one image. The existing editor upload path is reused. The entry stays a draft. Logged out, the save control is absent. Download still works.

## Calls made here

- The view cuts. There is no door-opening animation.
- An empty mark does not take a picture.
- The saved draft title is "Photobooth".
- The inner door reuses the island door's occupy slot rather than a second server object.
- Pose and dance keep working inside, because they are presence and must not clear the door slot.

## What is left to the builder

- The room's measurements, materials, light, and the exact mark rectangle and camera, using the existing Lounge palette and the current Senja or Malam setting.
- The exact stand points in front of both doors, using the walker.
- How a remote avatar is parented into the room group, following `players.js`.
- The journal book picker, reusing the journal client rather than a new API.

## Risks

- A worker deployed without the new registry rejects Masuk. Ship the registry with that worker build. Rollback is reverting the registry and the client. Occupancy then behaves as it does today.
- A client that still sends `release` on every step will eject people from the house. The room walker must not do that.
- Webcam pictures are personal. They stay in the browser until a deliberate save, and the save goes only to the taker's journal.

## Acceptance

- With the cabin visible, clicking the door walks you up and puts you in the room. Keluar returns you to the path in front of the cabin.
- A second person on the same island can enter and is not drawn on the island while inside. Standing on the mark includes them in the other person's character photo. Standing off the mark leaves them out.
- Walking inside does not exit. Foto kamera never appears on the other person's screen.
- Download works logged out. Save, while logged in, creates one draft entry with that image in the chosen book and does not publish it.
- Hiding the cabin removes the door. An existing saved island with a door mesh can be entered without "Gunakan layout terbaru".

## Tests

- Registry: `door` has five slots and `enter` is `occupy`. The interactable tests still pass.
- Client: entering does not release on room movement. Keluar does. The character shot includes only avatars on the mark. A denied camera leaves the character action usable.
- Worker: the existing occupy tests cover the effect. One test that `enter` resolves and a sixth occupant is denied.
- No production deploy unless Rifky asks.
