#pragma once

#include "Camera/CameraActor.h"
#include "Core/BroadcastCamera.h"
#include "CoreMinimal.h"
#include "GridironBroadcastCamera.generated.h"

/** Raised camera that follows a pawn from behind the offence. Tune it in Core/BroadcastCamera.h. */
UCLASS()
class GRIDIRON27_API AGridironBroadcastCamera : public ACameraActor
{
	GENERATED_BODY()

public:
	AGridironBroadcastCamera();

	virtual void Tick(float DeltaSeconds) override;

	void SetSubject(AActor* NewSubject);

	/** Jump straight to the subject on the next frame, e.g. after a teleport. */
	void Cut() { Rig.Cut(); }

private:
	TWeakObjectPtr<AActor> Subject;
	Gridiron::FBroadcastCamera Rig;
};
