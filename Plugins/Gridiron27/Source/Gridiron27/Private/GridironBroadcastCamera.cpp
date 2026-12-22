#include "GridironBroadcastCamera.h"

#include "Camera/CameraComponent.h"

AGridironBroadcastCamera::AGridironBroadcastCamera()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickGroup = TG_PostPhysics; // after the player has moved
	GetCameraComponent()->SetConstraintAspectRatio(false);
	GetCameraComponent()->SetFieldOfView(static_cast<float>(Rig.Tuning.FieldOfView));
}

void AGridironBroadcastCamera::SetSubject(AActor* NewSubject)
{
	if (Subject.Get() != NewSubject)
	{
		Subject = NewSubject;
		Rig.Cut();
	}
}

void AGridironBroadcastCamera::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	const AActor* Target = Subject.Get();
	if (!Target)
	{
		return;
	}
	const FVector Location = Target->GetActorLocation();
	const FVector Velocity = Target->GetVelocity();
	const Gridiron::FCameraPose Pose = Rig.Update({Location.X, Location.Y, Location.Z}, {Velocity.X, Velocity.Y, Velocity.Z}, DeltaSeconds);
	const FVector Eye(Pose.Position.X, Pose.Position.Y, Pose.Position.Z);
	const FVector Aim(Pose.LookAt.X, Pose.LookAt.Y, Pose.LookAt.Z);
	SetActorLocationAndRotation(Eye, (Aim - Eye).Rotation());
}
