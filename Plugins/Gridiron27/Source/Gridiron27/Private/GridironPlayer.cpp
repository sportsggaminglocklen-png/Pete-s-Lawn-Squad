#include "GridironPlayer.h"

#include "Components/CapsuleComponent.h"
#include "Components/StaticMeshComponent.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GridironPlaceholder.h"

AGridironPlayer::AGridironPlayer()
{
	using namespace GridironPlaceholder;
	GetCapsuleComponent()->InitCapsuleSize(38, 94);

	bUseControllerRotationYaw = false;
	UCharacterMovementComponent* Movement = GetCharacterMovement();
	Movement->bOrientRotationToMovement = true;
	Movement->RotationRate = FRotator(0, 600, 0);
	Movement->MaxWalkSpeed = RunSpeed;
	Movement->MaxAcceleration = 1100;
	Movement->BrakingDecelerationWalking = 1300;
	Movement->GroundFriction = 5;
	Movement->bUseSeparateBrakingFriction = true;
	Movement->BrakingFriction = 0.5f;

	// Heights are measured from the capsule centre, 94 cm above the turf.
	USceneComponent* Body = GetCapsuleComponent();
	Jersey.Add(AddPiece(this, TEXT("Torso"), Body, EShape::Cube, FVector(0, 0, 25), FVector(26, 42, 55)));
	Jersey.Add(AddPiece(this, TEXT("ShoulderPads"), Body, EShape::Cube, FVector(0, 0, 50), FVector(34, 62, 16)));
	Jersey.Add(AddPiece(this, TEXT("Helmet"), Body, EShape::Sphere, FVector(2, 0, 76), FVector(32, 27, 30)));
	Pants.Add(AddPiece(this, TEXT("FaceMask"), Body, EShape::Cube, FVector(19, 0, 72), FVector(5, 16, 10)));
	Pants.Add(AddPiece(this, TEXT("LegLeft"), Body, EShape::Cylinder, FVector(0, -12, -48), FVector(18, 18, 92)));
	Pants.Add(AddPiece(this, TEXT("LegRight"), Body, EShape::Cylinder, FVector(0, 12, -48), FVector(18, 18, 92)));
}

void AGridironPlayer::OnConstruction(const FTransform& Transform)
{
	Super::OnConstruction(Transform);
	for (UStaticMeshComponent* Piece : Jersey)
	{
		GridironPlaceholder::Tint(Piece, FLinearColor(0.45f, 0.02f, 0.02f));
	}
	for (UStaticMeshComponent* Piece : Pants)
	{
		GridironPlaceholder::Tint(Piece, FLinearColor(0.75f, 0.75f, 0.75f));
	}
}

void AGridironPlayer::SetSprinting(bool bSprint)
{
	GetCharacterMovement()->MaxWalkSpeed = bSprint ? SprintSpeed : RunSpeed;
}
